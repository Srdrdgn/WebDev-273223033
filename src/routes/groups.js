import express from 'express';
import { requireAuthApi } from '../middleware/auth.js';
import {
  createGroup,
  deleteGroup,
  getGroupDetail,
  joinGroup,
  leaveGroup,
  listCourses,
  listGroups,
  updateGroup,
} from '../../services/groups.js';
import { summarizeGroupNotes } from '../../services/summary.js';

const router = express.Router();

router.get('/api/courses', async (_req, res, next) => {
  try {
    const courses = await listCourses();
    return res.json({ courses });
  } catch (err) {
    return next(err);
  }
});

router.get('/api/groups', requireAuthApi, async (req, res, next) => {
  try {
    const groups = await listGroups(req.user.id, {
      courseId: req.query.courseId,
      tag: req.query.tag,
      search: req.query.q,
    });
    return res.json({ groups });
  } catch (err) {
    return next(err);
  }
});

router.post('/api/groups', requireAuthApi, async (req, res, next) => {
  try {
    const group = await createGroup(req.user.id, req.body ?? {});
    return res.status(201).json({ group });
  } catch (err) {
    return next(err);
  }
});

router.get('/api/groups/:id', requireAuthApi, async (req, res, next) => {
  try {
    const group = await getGroupDetail(req.user.id, req.params.id);
    return res.json({ group });
  } catch (err) {
    return next(err);
  }
});

router.patch('/api/groups/:id', requireAuthApi, async (req, res, next) => {
  try {
    const group = await updateGroup(req.user.id, req.params.id, req.body ?? {});
    return res.json({ group });
  } catch (err) {
    return next(err);
  }
});

router.delete('/api/groups/:id', requireAuthApi, async (req, res, next) => {
  try {
    await deleteGroup(req.user.id, req.params.id);
    return res.status(200).json({ deleted: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/api/groups/:id/join', requireAuthApi, async (req, res, next) => {
  try {
    const membership = await joinGroup(req.user.id, req.params.id);
    return res.status(201).json({ membership });
  } catch (err) {
    return next(err);
  }
});

router.post('/api/groups/:id/leave', requireAuthApi, async (req, res, next) => {
  try {
    const result = await leaveGroup(req.user.id, req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/api/groups/:id/notes/summarize', requireAuthApi, async (req, res, next) => {
  try {
    const result = await summarizeGroupNotes(req.user.id, req.params.id, req.body?.notes);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;

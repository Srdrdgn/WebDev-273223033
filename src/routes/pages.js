import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { requireAuthPage } from '../middleware/auth.js';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '../../public');

const router = express.Router();

router.get('/', (req, res) => {
  return res.redirect(302, req.user ? '/groups' : '/login');
});

router.get('/login', (req, res) => {
  if (req.user) return res.redirect(302, '/groups');
  return res.sendFile(join(publicDir, 'login.html'));
});

router.get('/groups', requireAuthPage, (_req, res) => {
  return res.sendFile(join(publicDir, 'groups.html'));
});

router.get('/groups/new', requireAuthPage, (_req, res) => {
  return res.sendFile(join(publicDir, 'new-group.html'));
});

router.get('/groups/:id', requireAuthPage, (_req, res) => {
  return res.sendFile(join(publicDir, 'group-detail.html'));
});

export default router;

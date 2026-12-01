import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config } from './config.js';
import db from '../db.js';
import { attachUser } from './middleware/auth.js';
import authRouter from './routes/auth.js';
import groupsRouter from './routes/groups.js';
import sessionsRouter from './routes/sessions.js';
import pagesRouter from './routes/pages.js';
import { runMigrations, seedDemoData } from './db/migrate.js';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '../public');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static(publicDir));
app.use(attachUser);

process.on('unhandledRejection', (err) => {
  console.error('unhandledRejection:', err);
});

app.get('/health', async (_req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok', db: 'ok' });
  } catch (err) {
    console.error('health check failed:', err.message);
    res.status(503).json({ status: 'error', db: 'down' });
  }
});

app.use(pagesRouter);
app.use(authRouter);
app.use(groupsRouter);
app.use(sessionsRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  const status = err.status ?? (err.type === 'entity.parse.failed' ? 400 : 500);
  const message =
    err.status && err.status < 500
      ? err.message
      : status < 500
        ? 'That request is not valid'
        : 'Something went wrong on our side';
  res.status(status).json({ error: message });
});

/* c8 ignore start */
if (process.env.NODE_ENV !== 'test') {
  try {
    if (process.env.AUTO_MIGRATE !== 'false') {
      await runMigrations();
      if (process.env.SEED_DEMO === 'true') {
        await seedDemoData();
      }
    }
  } catch (err) {
    console.error('startup migration failed:', err.message);
  }
  app.listen(config.port, () => {
    console.log(`listening on port ${config.port}`);
  });
}
/* c8 ignore stop */

export default app;

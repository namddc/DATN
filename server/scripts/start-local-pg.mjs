import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const databaseDir = path.resolve(__dirname, '../../.pgdata');

const pg = new EmbeddedPostgres({
  databaseDir,
  user: 'hanyuai',
  password: 'hanyuai_secret',
  port: 5433,
  persistent: true,
  initdbFlags: ['-E', 'UTF8', '--locale=C']
});

async function run() {
  if (!fs.existsSync(path.join(databaseDir, 'PG_VERSION'))) {
    console.log('[LocalPG] Initializing PostgreSQL data directory...');
    await pg.initialise();
  }

  console.log('[LocalPG] Starting PostgreSQL on 127.0.0.1:5433...');
  await pg.start();

  try {
    await pg.createDatabase('hanyuai');
    console.log('[LocalPG] Created database "hanyuai".');
  } catch (err) {
    const msg = String(err?.message || err);
    if (!msg.toLowerCase().includes('already exists')) {
      console.log('[LocalPG] Database notice:', msg);
    }
  }

  console.log('[LocalPG] PostgreSQL ready on 127.0.0.1:5433 (db=hanyuai)');
}

const shutdown = async () => {
  try {
    await pg.stop();
  } catch {
    // ignore
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

run().catch((err) => {
  console.error('[LocalPG] Failed:', err);
  process.exit(1);
});

setInterval(() => {}, 60000);

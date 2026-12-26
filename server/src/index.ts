import { app } from './app';
import { env } from './config/env';

const server = app.listen(env.port, () => {
  console.log(`[HanyuAI Server] Listening on port ${env.port} (${env.nodeEnv})`);
});
server.keepAliveTimeout = 95_000;
server.headersTimeout = 96_000;

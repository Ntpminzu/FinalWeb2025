import app from './app.js';
import { env } from './config/env.js';
import { startCourseSearchIndexer } from './modules/courses/services/course-search-index.service.js';
import { closeSearchClient } from './config/elasticsearch.js';
import db from './config/database.js';

const server = app.listen(env.port, () => console.log(`Server is running at http://localhost:${env.port}`));
const indexer = startCourseSearchIndexer();
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  server.close();
  server.closeAllConnections();
  await indexer?.stop();
  await closeSearchClient();
  await db.destroy();
}
process.on('SIGINT', close);
process.on('SIGTERM', close);

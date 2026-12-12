import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { config } from './config.ts';
import './db/db.ts';
import { seed } from './pipeline/seed.ts';
import { routes } from './api/routes.ts';
import { userRoutes } from './api/userRoutes.ts';
import { assistantRoutes } from './api/assistantRoutes.ts';
import { runPipeline } from './pipeline/jobs.ts';

const app = Fastify({ logger: { level: 'info' } });
await app.register(cors, { origin: true });
await app.register(routes);
await app.register(userRoutes);
await app.register(assistantRoutes);

if (existsSync(config.webDist)) {
  await app.register(fastifyStatic, { root: config.webDist });
  app.setNotFoundHandler((req, reply) => (req.url.startsWith('/api') ? reply.code(404).send({ error: 'Not found' }) : reply.sendFile('index.html')));
}

seed();
await app.listen({ port: config.port, host: '0.0.0.0' });

if (!config.disableScheduler) {
  const tick = () => runPipeline().then((r) => app.log.info({ pipeline: r }, 'pipeline run complete')).catch((e) => app.log.error(e));
  tick();
  setInterval(tick, config.pipelineIntervalMin * 60_000);
}

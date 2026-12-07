import { app } from './app';
import type { Env } from './config/env';
import { runScheduledTick } from './worker/tick';

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    return app.fetch(request, env, ctx);
  },
  scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(runScheduledTick(env, controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;

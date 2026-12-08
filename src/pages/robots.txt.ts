import type { APIRoute } from 'astro';
import { buildRobotsTxt } from '../lib/syndication.ts';

export const GET: APIRoute = () => {
  return new Response(buildRobotsTxt(), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};

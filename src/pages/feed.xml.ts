import type { APIRoute } from 'astro';
import { buildFeedXml } from '../lib/syndication.ts';

export const GET: APIRoute = () => {
  return new Response(buildFeedXml(), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};

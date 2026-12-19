#!/usr/bin/env node
/**
 * Lightweight local dev server for AMSS Vercel serverless API handlers.
 * Uses Node built-in http module (zero extra dependencies).
 *
 * Usage:
 *   node --env-file=.env scripts/dev-api-server.js
 */

import http from 'node:http';
import loginHandler from '../api/auth/login.js';
import logoutHandler from '../api/auth/logout.js';
import meHandler from '../api/auth/me.js';
import overviewHandler from '../api/admin/overview.js';
import cloudinarySignHandler from '../api/admin/cloudinary-sign.js';
import activitiesIndexHandler from '../api/activities/index.js';
import activitiesIdHandler from '../api/activities/[id].js';
import teamIndexHandler from '../api/team/index.js';
import teamIdHandler from '../api/team/[id].js';

const PORT = Number(process.env.API_PORT || 3001);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  req.query = Object.fromEntries(url.searchParams.entries());

  try {
    if (pathname === '/api/auth/login') return await loginHandler(req, res);
    if (pathname === '/api/auth/logout') return await logoutHandler(req, res);
    if (pathname === '/api/auth/me') return await meHandler(req, res);
    if (pathname === '/api/admin/overview') return await overviewHandler(req, res);
    if (pathname === '/api/admin/cloudinary-sign') return await cloudinarySignHandler(req, res);
    if (pathname === '/api/activities') return await activitiesIndexHandler(req, res);
    if (pathname === '/api/team') return await teamIndexHandler(req, res);

    if (pathname.startsWith('/api/activities/')) {
      req.query.id = decodeURIComponent(pathname.slice('/api/activities/'.length));
      return await activitiesIdHandler(req, res);
    }

    if (pathname.startsWith('/api/team/')) {
      req.query.id = decodeURIComponent(pathname.slice('/api/team/'.length));
      return await teamIdHandler(req, res);
    }

    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        success: false,
        error: { code: 'NOT_FOUND', message: `API route not found: ${pathname}` },
      })
    );
  } catch (err) {
    console.error('[Dev API Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          success: false,
          error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error.' },
        })
      );
    }
  }
});

server.listen(PORT, () => {
  console.log(`AMSS local API server running at http://localhost:${PORT}`);
});

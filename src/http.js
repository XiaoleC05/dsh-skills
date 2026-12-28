// HTTP adapter for the Skills Console API (Node IncomingMessage/ServerResponse).
import { SkillConsoleError } from './service.js';

export const API_PREFIX = '/skills-console/api';
export const MAX_BODY_BYTES = 16 * 1024 * 1024;

const ROUTES = new Map([
  ['state', { method: 'GET' }],
  ['detail', { method: 'GET' }],
  ['export', { method: 'GET' }],
  ['capabilities', { method: 'GET' }],
  ['save', { method: 'POST' }],
  ['delete', { method: 'POST' }],
  ['import', { method: 'POST' }],
  ['clone', { method: 'POST' }],
  ['capabilities/toggle', { method: 'POST' }],
]);

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  if (!res.headersSent) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length,
      ...SECURITY_HEADERS,
    });
  }
  res.end(body);
}

function sendError(res, err) {
  const error = { code: err.code || 'internal_error', message: err.message || 'Error' };
  if (err.fieldErrors && Object.keys(err.fieldErrors).length > 0) error.fieldErrors = err.fieldErrors;
  if (err.details !== undefined) error.details = err.details;
  const status = Number.isInteger(err.status) ? err.status : 500;
  return sendJson(res, status, { ok: false, error });
}

function requestIsSameOriginPost(req) {
  const origin = req.headers.origin;
  const hostHeader = req.headers.host;
  if (origin !== undefined) {
    if (typeof origin !== 'string' || typeof hostHeader !== 'string' || hostHeader === '') return false;
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const expectedHost = hostHeader.trim().toLowerCase();
    const actualHost = parsed.host.toLowerCase();
    if (actualHost !== expectedHost) {
      const defaultPort = parsed.protocol === 'https:' ? '443' : '80';
      const withPort = parsed.port ? actualHost : `${parsed.hostname.toLowerCase()}:${defaultPort}`;
      if (withPort !== expectedHost) return false;
    }
  }
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined) {
    const value = String(site).toLowerCase();
    if (value !== 'same-origin' && value !== 'none') return false;
  }
  return true;
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let overflow = false;
    let total = 0;
    const chunks = [];
    // Once the client starts streaming over the limit, keep draining until its body ends
    // so the 413 response is not lost to a TCP reset. Beyond this hard cap, cut it off.
    const drainCap = maxBytes + 64 * 1024 * 1024;
    const cleanup = () => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('aborted', onAborted);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const tooLarge = () => new SkillConsoleError(413, 'too_large', `Request body exceeds ${Math.floor(maxBytes / (1024 * 1024))} MiB`);
    const onData = (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (overflow) {
        if (total > drainCap) {
          settled = true;
          cleanup();
          try {
            req.destroy();
          } catch {
            /* ignore */
          }
          reject(tooLarge());
        }
        return;
      }
      if (total > maxBytes) {
        overflow = true;
        chunks.length = 0;
        return;
      }
      chunks.push(buf);
    };
    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (overflow) {
        reject(tooLarge());
        return;
      }
      const raw = Buffer.concat(chunks, total);
      if (raw.length === 0) {
        reject(new SkillConsoleError(400, 'invalid_request', 'Request body is empty'));
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(raw.toString('utf8'));
      } catch {
        reject(new SkillConsoleError(400, 'invalid_request', 'Request body is not valid JSON'));
        return;
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        reject(new SkillConsoleError(400, 'invalid_request', 'Request body must be a JSON object'));
        return;
      }
      resolve(parsed);
    };
    const onError = () => fail(new SkillConsoleError(400, 'invalid_request', 'Failed to read the request body'));
    const onAborted = () => fail(new SkillConsoleError(400, 'invalid_request', 'The request was aborted'));
    const contentLength = req.headers['content-length'];
    if (contentLength !== undefined) {
      const text = String(contentLength).trim();
      if (!/^\d+$/.test(text)) {
        fail(new SkillConsoleError(400, 'invalid_request', 'Invalid Content-Length header'));
        return;
      }
      const length = Number(text);
      if (length > maxBytes) {
        settled = true;
        try {
          req.resume();
        } catch {
          /* drain best effort */
        }
        reject(new SkillConsoleError(413, 'too_large', `Request body exceeds ${Math.floor(maxBytes / (1024 * 1024))} MiB`));
        return;
      }
      if (length === 0) {
        fail(new SkillConsoleError(400, 'invalid_request', 'Request body is empty'));
        return;
      }
    }
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

function requireId(url) {
  const id = url.searchParams.get('id');
  if (id === null || id === '') throw new SkillConsoleError(400, 'invalid_request', 'Query parameter "id" is required');
  return id;
}

export function createApiHandler(service, options = {}) {
  if (!service || typeof service.getState !== 'function') throw new TypeError('createApiHandler requires a SkillConsoleService');
  const logger = options.logger || console;
  const maxBodyBytes = Number.isFinite(options.maxBodyBytes) ? options.maxBodyBytes : MAX_BODY_BYTES;
  const capabilities = options.capabilities || options.capabilityService || null;
  const requireCapabilities = () => {
    if (!capabilities || typeof capabilities.getCapabilities !== 'function' || typeof capabilities.toggleCapability !== 'function') {
      throw new SkillConsoleError(503, 'unavailable', 'The capability service is not available');
    }
    return capabilities;
  };

  return async function skillsConsoleApiHandler(req, res, peer) {
    try {
      if (!peer || !peer.principal || peer.principal.kind !== 'owner') {
        return sendError(res, new SkillConsoleError(403, 'forbidden', 'Only the workspace owner can use the Skills Console API'));
      }
      let url;
      try {
        url = new URL(req.url || '/', 'http://localhost');
      } catch {
        return sendError(res, new SkillConsoleError(400, 'invalid_request', 'Malformed request URL'));
      }
      const pathname = url.pathname;
      let routeName = null;
      if (pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)) {
        const rest = pathname.slice(API_PREFIX.length).replace(/^\/+/, '');
        if (ROUTES.has(rest)) routeName = rest;
      }
      if (!routeName) return sendError(res, new SkillConsoleError(404, 'not_found', 'Unknown API endpoint'));
      const route = ROUTES.get(routeName);
      const method = String(req.method || 'GET').toUpperCase();
      if (method !== route.method) {
        if (!res.headersSent) res.setHeader('Allow', route.method);
        return sendError(res, new SkillConsoleError(405, 'method_not_allowed', `Method ${method} is not allowed; use ${route.method}`));
      }
      if (route.method === 'POST') {
        if (!requestIsSameOriginPost(req)) {
          return sendError(res, new SkillConsoleError(403, 'forbidden', 'Cross-origin POST requests are not allowed'));
        }
        const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (contentType !== 'application/json') {
          return sendError(res, new SkillConsoleError(415, 'unsupported_file', 'Content-Type must be application/json'));
        }
      }

      switch (routeName) {
        case 'state': {
          const state = await service.getState();
          return sendJson(res, 200, { ok: true, ...state });
        }
        case 'detail': {
          const id = requireId(url);
          const { skill } = await service.getDetail(id);
          return sendJson(res, 200, { ok: true, skill });
        }
        case 'export': {
          const id = requireId(url);
          const result = await service.exportSkill(id);
          if (res.writableEnded) return;
          const buffer = Buffer.isBuffer(result.buffer) ? result.buffer : Buffer.from(result.buffer);
          const rawName = String(result.filename || `${result.name || 'skill'}.zip`);
          const safeName = rawName.replace(/[\r\n"\\]/g, '_');
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${safeName}"`,
            'Content-Length': buffer.length,
            ...SECURITY_HEADERS,
          });
          res.end(buffer);
          return;
        }
        case 'capabilities': {
          const result = await requireCapabilities().getCapabilities();
          return sendJson(res, 200, { ok: true, ...result });
        }
        case 'capabilities/toggle': {
          const caps = requireCapabilities();
          const body = await readJsonBody(req, maxBodyBytes);
          const result = await caps.toggleCapability(body);
          return sendJson(res, 200, {
            ok: true,
            changed: result.changed === true,
            policy: result.policy,
            capabilities: result.capabilities,
          });
        }
        case 'save': {
          const body = await readJsonBody(req, maxBodyBytes);
          const result = await service.saveSkill(body);
          return sendJson(res, 200, { ok: true, ...result });
        }
        case 'clone': {
          const body = await readJsonBody(req, maxBodyBytes);
          if (typeof body.id !== 'string' || body.id === '') {
            throw new SkillConsoleError(400, 'invalid_request', '"id" is required');
          }
          if (typeof body.name !== 'string' || body.name.trim() === '') {
            throw new SkillConsoleError(400, 'invalid_request', '"name" is required');
          }
          const result = await service.cloneSkill(body);
          return sendJson(res, 200, { ok: true, ...result });
        }
        case 'delete': {
          const body = await readJsonBody(req, maxBodyBytes);
          if (typeof body.id !== 'string' || body.id === '') {
            throw new SkillConsoleError(400, 'invalid_request', '"id" is required');
          }
          const result = await service.deleteSkill(body.id);
          return sendJson(res, 200, { ok: true, id: result && result.id !== undefined ? result.id : body.id });
        }
        case 'import': {
          const body = await readJsonBody(req, maxBodyBytes);
          if (typeof body.fileName !== 'string' || body.fileName === '') {
            throw new SkillConsoleError(400, 'invalid_request', '"fileName" is required');
          }
          if (typeof body.dataBase64 !== 'string') {
            throw new SkillConsoleError(400, 'invalid_request', '"dataBase64" is required');
          }
          const mode = body.mode === undefined || body.mode === null || body.mode === '' ? 'skip' : body.mode;
          const result = await service.importSkill(body.fileName, body.dataBase64, mode, { scope: body.scope, workspacePath: body.workspacePath });
          return sendJson(res, 200, { ok: true, result });
        }
        default:
          return sendError(res, new SkillConsoleError(404, 'not_found', 'Unknown API endpoint'));
      }
    } catch (err) {
      if (res.writableEnded) return;
      if (err instanceof SkillConsoleError) {
        try {
          return sendError(res, err);
        } catch {
          return;
        }
      }
      try {
        const log = typeof logger.error === 'function' ? logger.error.bind(logger) : console.error;
        log('[skills-console] Unexpected API error:', err);
      } catch {
        /* logging must never break the response */
      }
      if (res.headersSent) {
        try {
          res.end();
        } catch {
          /* ignore */
        }
        return;
      }
      try {
        return sendError(res, new SkillConsoleError(500, 'internal_error', 'Internal server error'));
      } catch {
        return;
      }
    }
  };
}

// Skills Console — DSH Host plugin entry.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { SkillConsoleService } from './src/service.js';
import { CapabilityService } from './src/capabilities.js';
import { createApiHandler } from './src/http.js';
import {
  defaultCatalogFile,
  filterPreStepMessages,
  guardReason,
  normalizeEngine,
  readCapabilityCatalogSync,
} from './src/enforcement.js';

export const inject = ['webServer'];

const API_PATH = '/skills-console/api';

export function apply(ctx, config = {}) {
  const cfg = config && typeof config === 'object' ? config : {};
  const pickString = (value) => (typeof value === 'string' && value.trim() !== '' ? value : undefined);

  const dshHome = pickString(cfg.dshHome) || pickString(process.env.DSH_HOME) || join(homedir(), '.dsh');
  const libraryDir = pickString(cfg.libraryDir) || join(dshHome, 'skills');
  const agentsHome = pickString(cfg.agentsHome) || pickString(process.env.DSH_AGENTS_HOME) || join(homedir(), '.agents');
  const bundledSkillDir = pickString(cfg.bundledSkillDir) || pickString(process.env.DSH_BUNDLED_SKILL_DIR);

  // Services are optional and may activate later: look them up on every call.
  const readService = (name) => {
    try {
      return typeof ctx.get === 'function' ? ctx.get(name) : undefined;
    } catch {
      return undefined;
    }
  };

  const service = new SkillConsoleService({
    libraryDir,
    agentsHome,
    bundledSkillDir,
    getWorkspaces: () => {
      try {
        const registry = readService('workspaceRegistry');
        if (!registry || typeof registry.list !== 'function') return [];
        const list = registry.list();
        if (!Array.isArray(list)) return [];
        // DSH 0.4.0-alpha.1+ Workspace has no path/directory/root: the project root is the
        // main directory of defaultEnvironmentId, read synchronously from the registry's
        // environments store. Older hosts (<= 0.3.0-rc.5) lack that store and keep exposing
        // the legacy path fields, which are used only as a fallback.
        const environments = registry.environments;
        const rootOf = (w) => {
          const id = w.defaultEnvironmentId;
          if (typeof id === 'string' && id !== '' && environments && typeof environments.mainDirectory === 'function') {
            try {
              const main = environments.mainDirectory(id);
              if (typeof main === 'string' && main !== '') return main;
            } catch {
              // Unknown or unreadable environment: fall through to the legacy fallback.
            }
          }
          const legacy = w.path ?? w.directory ?? w.root;
          return typeof legacy === 'string' && legacy !== '' ? legacy : undefined;
        };
        const workspaces = [];
        for (const w of list) {
          if (!w) continue;
          const root = rootOf(w);
          if (root !== undefined) workspaces.push({ path: root, title: typeof w.title === 'string' ? w.title : '' });
        }
        return workspaces;
      } catch {
        return [];
      }
    },
    getRegistrySkills: async (cwd) => {
      try {
        const skills = readService('skills');
        if (!skills || typeof skills.snapshot !== 'function') return { skills: [], complete: false };
        const snapshot = await skills.snapshot({ cwd });
        if (!snapshot || !Array.isArray(snapshot.skills)) return { skills: [], complete: false };
        return { skills: snapshot.skills, complete: !!snapshot.complete };
      } catch {
        return { skills: [], complete: false };
      }
    },
    getRegistrySkill: async (name, cwd) => {
      try {
        const skills = readService('skills');
        if (!skills || typeof skills.get !== 'function') return undefined;
        return await skills.get(name, cwd === null || cwd === undefined ? {} : { cwd });
      } catch {
        return undefined;
      }
    },
  });

  const dshProfileDir = Object.prototype.hasOwnProperty.call(cfg, 'dshProfileDir')
    ? pickString(cfg.dshProfileDir) || null
    : pickString(process.env.DSH_PROFILE_DIR) || null;

  // Host services are optional: MCP rows are best-effort and the profile patch is a fallback.
  const readHost = (name) => {
    const viaGet = readService(name);
    if (viaGet !== undefined) return viaGet;
    try {
      return ctx[name];
    } catch {
      return undefined;
    }
  };
  const readDshMcpRows = () => {
    for (const name of ['configEditor', 'loader']) {
      try {
        const host = readHost(name);
        if (!host || typeof host.entries !== 'function') continue;
        const raw = host.entries();
        const list = Array.isArray(raw) ? raw : raw && typeof raw[Symbol.iterator] === 'function' ? [...raw] : [];
        if (list.length > 0) return list;
      } catch {
        /* try the next host service */
      }
    }
    return [];
  };

  const capabilityService = new CapabilityService({
    dshHome,
    storageDir: pickString(cfg.storageDir) || pickString(process.env.DSH_SKILLS_CONSOLE_STORAGE_DIR),
    engineRoots: cfg.engineRoots && typeof cfg.engineRoots === 'object' && !Array.isArray(cfg.engineRoots) ? cfg.engineRoots : undefined,
    dshProfileDir,
    getDshState: async () => {
      try {
        const state = await service.getState();
        return state && Array.isArray(state.skills) ? state : { skills: [] };
      } catch {
        return { skills: [] };
      }
    },
    getDshMcp: readDshMcpRows,
    logger: console,
  });

  const catalogFile = defaultCatalogFile(capabilityService.storageDir);
  const warn = (message, error) => {
    try {
      console.warn(message, error);
    } catch {
      /* logging must never break a hook */
    }
  };

  // Build the catalog in the background so enforcement works before the console is opened.
  try {
    Promise.resolve(capabilityService.getCapabilities()).catch((error) => {
      warn('skills-console: capability catalog build failed', error);
    });
  } catch (error) {
    warn('skills-console: capability catalog build failed', error);
  }

  const engineOf = (agent) => {
    try {
      const harness = readHost('harness');
      const binding = typeof harness?.bindingOf === 'function' ? harness.bindingOf(agent?.session) : undefined;
      return normalizeEngine(binding?.engine);
    } catch {
      return 'dsh';
    }
  };

  const handler = createApiHandler(service, { logger: console, capabilities: capabilityService });

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: API_PATH,
        auth: 'required',
        handler,
      }),
    'skills-console: API',
  );

  if (typeof ctx.on === 'function') {
    try {
      ctx.on(
        'agent/pre-step',
        async (payload, next) => {
          const decision = await next();
          try {
            if (!decision || decision.kind !== 'enter') return decision;
            const catalog = readCapabilityCatalogSync(catalogFile);
            const messages = filterPreStepMessages(decision.messages, engineOf(payload?.agent), catalog);
            return messages === decision.messages ? decision : { ...decision, messages };
          } catch (error) {
            warn('skills-console: capability pre-step filter failed', error);
            return decision;
          }
        },
        { prepend: true },
      );
    } catch (error) {
      warn('skills-console: capability pre-step listener registration failed', error);
    }
  }

  let tools;
  try {
    tools = readService('tools') ?? ctx.tools;
  } catch {
    tools = undefined;
  }
  if (typeof tools?.guard === 'function') {
    const registerGuard = () =>
      tools.guard((execution) => {
        try {
          return guardReason(execution, engineOf(execution?.agent), readCapabilityCatalogSync(catalogFile));
        } catch (error) {
          warn('skills-console: capability guard failed', error);
          return undefined;
        }
      });
    try {
      if (typeof ctx.effect === 'function') {
        ctx.effect(registerGuard, 'skills-console: capability guard');
      } else {
        registerGuard();
      }
    } catch (error) {
      warn('skills-console: capability guard registration failed', error);
    }
  }
}

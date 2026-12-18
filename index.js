// Skills Console — DSH Host plugin entry.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { SkillConsoleService } from './src/service.js';
import { createApiHandler } from './src/http.js';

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
        return list
          .filter((w) => w && typeof w.path === 'string' && w.path !== '')
          .map((w) => ({ path: w.path, title: typeof w.title === 'string' ? w.title : '' }));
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

  const handler = createApiHandler(service, { logger: console });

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
}

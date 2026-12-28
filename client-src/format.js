const { tr, fieldErrorText, errorMessage, formatBytes, normalizeLf, formToRaw, uniqueCopyName, sourceLabel, classNames } = (() => {
  const ERROR_KEYS = {
    network: 'error.network',
    forbidden: 'error.forbidden',
    not_found: 'error.not_found',
    conflict: 'error.conflict',
    read_only: 'error.read_only',
    too_large: 'error.too_large',
    unsupported_file: 'error.unsupported_file',
    invalid_archive: 'error.invalid_archive',
    invalid_skill: 'error.invalid_skill',
    invalid_request: 'error.invalid_request',
    method_not_allowed: 'error.method_not_allowed',
    library_unreadable: 'error.library_unreadable',
    internal_error: 'error.internal_error',
    bad_response: 'error.bad_response',
  };

  const FIELD_ERROR_KEYS = {
    invalid_name: 'error.field.invalid_name',
    reserved_name: 'error.field.reserved_name',
    missing_name: 'error.field.missing_name',
    missing_description: 'error.field.missing_description',
    conflict: 'error.field.conflict',
    reserved: 'error.field.conflict',
    invalid_invocation: 'error.field.invalid_invocation',
    missing_frontmatter: 'error.field.missing_frontmatter',
    missing_skill_file: 'error.field.missing_skill_file',
    symlink_not_allowed: 'error.field.symlink_not_allowed',
    unclosed_frontmatter: 'error.field.unclosed_frontmatter',
    duplicate_key: 'error.field.duplicate_key',
    invalid_frontmatter: 'error.field.invalid_frontmatter',
    too_large: 'error.field.too_large',
    invalid_raw: 'error.field.invalid_raw',
    invalid_archive: 'error.field.invalid_archive',
  };

  function tr(t, key, vars) {
    let value = t(key);
    if (vars) {
      for (const name of Object.keys(vars)) {
        value = value.split('{' + name + '}').join(String(vars[name]));
      }
    }
    return value;
  }

  function fieldErrorText(t, code) {
    return t(FIELD_ERROR_KEYS[code] || 'error.field.unknown');
  }

  function errorMessage(t, error) {
    if (!error) return t('error.internal_error');
    if (error.code === 'invalid_skill' && error.fieldErrors) {
      const details = Object.keys(error.fieldErrors).map((field) => fieldErrorText(t, error.fieldErrors[field]));
      if (details.length > 0) return tr(t, 'error.fixFields', { details: details.join(t('common.listSeparator')) });
    }
    const key = ERROR_KEYS[error.code];
    if (key) return t(key);
    return tr(t, 'error.unknown', { message: error.message || String(error) });
  }

  function formatBytes(bytes) {
    if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }

  function normalizeLf(text) {
    return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  }

  function formToRaw(form) {
    const lines = ['---', 'name: ' + JSON.stringify(String(form.name || '').trim()), 'description: ' + JSON.stringify(String(form.description || '').trim())];
    const whenToUse = String(form.whenToUse || '').trim();
    if (whenToUse) lines.push('whenToUse: ' + JSON.stringify(whenToUse));
    if (form.modelInvocable === false) lines.push('disable-model-invocation: true');
    if (form.userInvocable === false) lines.push('user-invocable: false');
    lines.push('---', '');
    const body = normalizeLf(form.body || '').replace(/\s+$/, '');
    return lines.join('\n') + '\n' + body + '\n';
  }

  function uniqueCopyName(baseName, skills) {
    const taken = new Set(skills.filter((item) => item.editable).map((item) => item.name));
    let candidate = baseName + '-copy';
    let counter = 2;
    while (taken.has(candidate)) {
      candidate = baseName + '-copy-' + counter;
      counter += 1;
    }
    return candidate;
  }

  function sourceLabel(t, skill) {
    if (!skill) return t('source.unknown');
    const source = skill.source ? String(skill.source) : '';
    if (source === 'library' || skill.origin === 'library') return t('source.library');
    if (source === 'project-dsh' || source === 'project-agents' || source === 'workspace' || skill.origin === 'workspace') {
      if (skill.workspace && skill.workspace.title) return skill.workspace.title;
      return t('source.workspace');
    }
    if (source === 'user-agents') return t('source.userAgents');
    if (source === 'user-dsh' || source === 'user' || skill.origin === 'user') return t('source.user');
    if (source === 'bundled' || skill.origin === 'bundled') return t('source.bundled');
    if (source === 'custom') return t('source.custom');
    if (source === 'runtime') return t('source.runtime');
    if (source === 'builtin') return t('source.bundled');
    return source || t('source.other');
  }

  function classNames() {
    const out = [];
    for (let i = 0; i < arguments.length; i += 1) {
      const value = arguments[i];
      if (value) out.push(value);
    }
    return out.join(' ');
  }
  return { tr, fieldErrorText, errorMessage, formatBytes, normalizeLf, formToRaw, uniqueCopyName, sourceLabel, classNames };
})();

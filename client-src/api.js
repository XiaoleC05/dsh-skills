const { makeError, apiJson } = (() => {
  function makeError(code, message, extra) {
    const error = new Error(message || code);
    error.code = code;
    if (extra) Object.assign(error, extra);
    return error;
  }

  async function apiJson(path, options) {
    const opts = Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options || {});
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (opts.body !== undefined && headers['Content-Type'] === undefined) headers['Content-Type'] = 'application/json';
    opts.headers = headers;
    let response;
    try {
      response = await fetch(API_BASE + path, opts);
    } catch (cause) {
      throw makeError('network', cause && cause.message ? cause.message : 'network error');
    }
    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) {
      throw makeError(response.status === 401 || response.status === 403 ? 'forbidden' : 'bad_response', 'HTTP ' + response.status);
    }
    let payload;
    try {
      payload = await response.json();
    } catch (_cause) {
      throw makeError('bad_response', 'Invalid JSON response');
    }
    if (!response.ok || !payload || payload.ok === false) {
      const info = payload && payload.error ? payload.error : {};
      throw makeError(info.code || 'internal_error', info.message || ('HTTP ' + response.status), {
        fieldErrors: info.fieldErrors,
        details: info.details,
        status: response.status,
      });
    }
    return payload;
  }
  return { makeError, apiJson };
})();

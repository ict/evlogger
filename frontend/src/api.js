export function makeApi(baseUrl, token) {
  const base = baseUrl.replace(/\/$/, '');
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const req = async (path, opts = {}) => {
    const res = await fetch(base + path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...authHeaders, ...(opts.headers || {}) },
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) throw Object.assign(new Error('Unauthorized'), { status: 401 });
      const msg = Array.isArray(data.detail) ? data.detail.map((d) => d.msg).join(', ') : (data.detail || `HTTP ${res.status}`);
      throw new Error(msg);
    }
    return data;
  };

  const send = (method, path, data) => req(path, { method, body: data === undefined ? undefined : JSON.stringify(data) });
  const query = (p, keys) => {
    const q = new URLSearchParams({ limit: p.limit || 500, offset: p.offset || 0 });
    keys.forEach((k) => { if (p[k]) q.set(k, p[k]); });
    return q;
  };

  return {
    login(username, password) {
      const body = new URLSearchParams({ username, password, grant_type: 'password' });
      return fetch(base + '/users/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      }).then((r) => r.json().then((d) => (r.ok ? d : Promise.reject(new Error(d.detail || 'Login failed')))));
    },
    getMe: () => req('/users/me'),
    getCars: () => req('/car/?limit=100'),
    createCar: (d) => send('POST', '/car/', d),
    updateCar: (id, d) => send('PUT', `/car/${id}`, d),
    deleteCar: (id) => send('DELETE', `/car/${id}`),
    getCpos: () => req('/cpo/?limit=100&include_archived=true'),
    createCpo: (d) => send('POST', '/cpo/', d),
    updateCpo: (id, d) => send('PUT', `/cpo/${id}`, d),
    deleteCpo: (id) => send('DELETE', `/cpo/${id}`),
    getCharges: (p = {}) => req(`/charge/?${query(p, ['car_id', 'from_date', 'to_date'])}`),
    createCharge: (d) => send('POST', '/charge/', d),
    updateCharge: (id, d) => send('PUT', `/charge/${id}`, d),
    deleteCharge: (id) => send('DELETE', `/charge/${id}`),
    getExpenses: (p = {}) => req(`/expense/?${query(p, ['car_id', 'from_date', 'to_date', 'category', 'kind'])}`),
    createExpense: (d) => send('POST', '/expense/', d),
    updateExpense: (id, d) => send('PUT', `/expense/${id}`, d),
    deleteExpense: (id) => send('DELETE', `/expense/${id}`),
    register: (d) => send('POST', '/users/register', d),
    listApiTokens: () => req('/users/api-tokens'),
    createApiToken: (d) => send('POST', '/users/api-tokens', d),
    deleteApiToken: (id) => send('DELETE', `/users/api-tokens/${id}`),
    getAdminSettings: () => req('/admin/settings'),
    updateAdminSettings: (d) => send('PUT', '/admin/settings', d),
    // User management (admin only)
    getUsers: () => req('/admin/users'),
    getUserDetail: (userId) => req(`/admin/users/${userId}`),
    toggleUserAdmin: (userId) => send('POST', `/admin/users/${userId}/toggle-admin`),
    deleteUser: (userId) => send('DELETE', `/admin/users/${userId}`),
  };
}

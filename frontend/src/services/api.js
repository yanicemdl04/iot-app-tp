const getDefaultApiBaseUrl = () => {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }

  if (typeof window === 'undefined') {
    return 'http://localhost:3000/api';
  }

  const isLocalFrontend =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';

  if (isLocalFrontend && ['5173', '4173'].includes(window.location.port)) {
    return 'http://localhost:3000/api';
  }

  return `${window.location.origin}/api`;
};

const API_BASE_URL = getDefaultApiBaseUrl();
const ACCESS_TOKEN_KEY = 'auth_token';
const REFRESH_TOKEN_KEY = 'refresh_token';

let refreshInFlight = null;

const getStoredAccessToken = () => localStorage.getItem(ACCESS_TOKEN_KEY);
const getStoredRefreshToken = () => localStorage.getItem(REFRESH_TOKEN_KEY);

const storeTokenPair = (payload = {}) => {
  const accessToken = payload.accessToken || payload.token || '';
  const refreshToken = payload.refreshToken || '';

  if (accessToken) {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  }
  if (refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
};

const clearStoredTokens = () => {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
};

const shouldSkipRefresh = (path) =>
  path.startsWith('/auth/login') ||
  path.startsWith('/auth/register') ||
  path.startsWith('/auth/refresh') ||
  path.startsWith('/auth/logout');

const refreshAccessToken = async () => {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) {
    throw new Error('Session expirÃ©e');
  }

  refreshInFlight = (async () => {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refreshToken }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.data) {
      clearStoredTokens();
      throw new Error(payload?.message || 'Session expirÃ©e');
    }

    storeTokenPair(payload.data);
    return payload.data.accessToken || payload.data.token;
  })();

  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
};

async function request(path, options = {}) {
  const token = getStoredAccessToken();

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });

    const data = await response.json().catch(() => null);

    if (
      response.status === 401 &&
      !options._retry &&
      !shouldSkipRefresh(path) &&
      getStoredRefreshToken()
    ) {
      try {
        await refreshAccessToken();
        return request(path, {
          ...options,
          _retry: true,
        });
      } catch {
        clearStoredTokens();
      }
    }

    if (!response.ok) {
      const message = data?.message || 'Erreur lors de l\'appel à l\'API';
      const error = new Error(message);
      error.status = response.status;
      error.payload = data;
      throw error;
    }

    return data;
  } catch (error) {
    if (error.name === 'TypeError' && error.message.includes('fetch')) {
      throw new Error('Impossible de se connecter au serveur. Vérifiez que le backend est démarré.');
    }
    throw error;
  }
}

export const api = {
  // Authentification
  login: (email, password) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload) =>
    request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  refreshSession: (refreshToken) =>
    request('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),

  logout: (refreshToken) =>
    request('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),

  getProfile: () => request('/auth/profile'),

  getManagedAthletes: () => request('/auth/managed-athletes'),

  adminCreateUser: (payload) =>
    request('/auth/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  adminGetUsers: (params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/auth/admin/users${search ? `?${search}` : ''}`);
  },

  adminGetCoaches: () => request('/auth/admin/coaches'),

  adminGetAthletes: () => request('/auth/admin/athletes'),

  adminAssignCoachToAthlete: (athleteId, coachId) =>
    request(`/auth/admin/athletes/${athleteId}/coach`, {
      method: 'PATCH',
      body: JSON.stringify({ coachId: coachId || null }),
    }),

  adminAssignCoachToAthletes: (coachId, athleteIds) =>
    request('/auth/admin/athletes/assign', {
      method: 'POST',
      body: JSON.stringify({ coachId: coachId || null, athleteIds }),
    }),

  generateDevicePairCode: () =>
    request('/auth/device/pair', {
      method: 'POST',
    }),

  exchangeDevicePairCode: (pairCode, pairVerifier) =>
    request('/auth/device/exchange', {
      method: 'POST',
      body: JSON.stringify({ pairCode, pairVerifier }),
    }),

  // Sessions & données capteurs
  getSessions: (params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/sessions${search ? `?${search}` : ''}`);
  },

  getSessionById: (id) => request(`/sessions/${id}`),

  getLatestSensorData: (sessionId) =>
    request(`/sensor-data/${sessionId}/latest`),

  getMyLatestSensorData: () => request('/sensor-data/latest/me'),

  getManagedAthleteLatestSensorData: (userId) =>
    request(`/sensor-data/latest/users/${userId}`),

  getManagedAthletesLatestSensorData: () =>
    request('/sensor-data/latest/managed'),

  // Activités
  getActivities: (params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/activities${search ? `?${search}` : ''}`);
  },

  // Objectifs
  getGoals: (params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/goals${search ? `?${search}` : ''}`);
  },

  createGoal: (payload) =>
    request('/goals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAthleteGoals: (userId, params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/goals/users/${userId}${search ? `?${search}` : ''}`);
  },

  createGoalForAthlete: (userId, payload) =>
    request(`/goals/users/${userId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createGoalForAllManagedAthletes: (payload) =>
    request('/goals/users/all-managed', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateGoal: (goalId, payload) =>
    request(`/goals/${goalId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteGoal: (goalId) =>
    request(`/goals/${goalId}`, {
      method: 'DELETE',
    }),

  updateManagedAthleteGoal: (userId, goalId, payload) =>
    request(`/goals/users/${userId}/${goalId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteManagedAthleteGoal: (userId, goalId) =>
    request(`/goals/users/${userId}/${goalId}`, {
      method: 'DELETE',
    }),

  // Statistiques
  getStatistics: (params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/statistics${search ? `?${search}` : ''}`);
  },

  getProgressChart: (params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/statistics/chart${search ? `?${search}` : ''}`);
  },

  getAthleteStatistics: (userId, params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/statistics/users/${userId}${search ? `?${search}` : ''}`);
  },

  getAthleteProgressChart: (userId, params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/statistics/users/${userId}/chart${search ? `?${search}` : ''}`);
  },

  getAthleteSessions: (userId, params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/sessions/users/${userId}${search ? `?${search}` : ''}`);
  },

  getAthleteActivities: (userId, params = {}) => {
    const search = new URLSearchParams(params).toString();
    return request(`/activities/users/${userId}${search ? `?${search}` : ''}`);
  },
};

export { API_BASE_URL, ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, storeTokenPair, clearStoredTokens };

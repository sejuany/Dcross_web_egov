import axios from 'axios';
import { ATTACH_IMAGE_API, isAttachImageApiPath } from './attachImageScope';

const CSRF_HEADER = 'X-CSRF-TOKEN';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE']);
const PRE_AUTH_PATHS = new Set([
  '/api/login',
  '/api/numplateapp/login',
  '/api/numplateapp/password/reset',
  `${ATTACH_IMAGE_API}/login`,
  '/api/numplateapp/passkeys/login/options',
  '/api/numplateapp/passkeys/login/verify',
  '/api/numplateapp/id-card',
  '/api/auth/withauth/token',
  '/api/auth/withauth/verify',
  '/api/auth/mobile/request',
  '/api/auth/mobile/verify',
  '/api/company/search',
  '/api/company/association-list',
  '/api/company/branch-list',
  '/api/company/signup/sangsa-list',
  '/api/member/check-id',
  '/api/member/signup',
  '/api/log/login-enter',
]);
const AUTH_LIFECYCLE_PATHS = new Set([
  '/api/login',
  '/api/numplateapp/login',
  '/api/numplateapp/passkeys/login/verify',
  '/api/logout',
  '/api/numplateapp/password',
  '/api/auth/withauth/verify',
  '/api/auth/mobile/verify',
]);

const originalFetch = window.fetch.bind(window);
let csrfToken = null;
let csrfTokenPromise = null;

const requestInfo = (value) => {
  try {
    const raw = value instanceof Request ? value.url : String(value || '');
    const url = new URL(raw, window.location.href);
    return {
      path: url.pathname,
      sameOrigin: url.origin === window.location.origin,
    };
  } catch {
    return { path: '', sameOrigin: false };
  }
};

const isProtectedApiRequest = (urlValue, methodValue) => {
  const method = String(methodValue || 'GET').toUpperCase();
  const info = requestInfo(urlValue);
  return info.sameOrigin
    && info.path.startsWith('/api/')
    && !SAFE_METHODS.has(method)
    && !PRE_AUTH_PATHS.has(info.path)
    && !info.path.startsWith('/api/customer/')
    && !info.path.startsWith('/api/internal/');
};

const resetCsrfToken = () => {
  csrfToken = null;
  csrfTokenPromise = null;
};

const fetchCsrfToken = async (path) => {
  const response = await originalFetch(path, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('CSRF 토큰을 발급받지 못했습니다.');
  const body = await response.json();
  if (!body?.token) throw new Error('CSRF 토큰 응답이 올바르지 않습니다.');
  return body.token;
};

const loadCsrfToken = async () => {
  if (csrfToken) {
    return csrfToken;
  }
  if (!csrfTokenPromise) {
    csrfTokenPromise = fetchCsrfToken('/api/csrf-token')
      .then((token) => {
        csrfToken = token;
        return csrfToken;
      })
      .finally(() => {
        csrfTokenPromise = null;
      });
  }
  return csrfTokenPromise;
};

// 이미지 전용 쿠키는 다른 이미지 탭에서도 바뀔 수 있으므로 POST 직전에 해당 세션의 토큰을 읽는다.
const csrfTokenFor = (path) => isAttachImageApiPath(path)
  ? fetchCsrfToken(`${ATTACH_IMAGE_API}/csrf-token`) : loadCsrfToken();

axios.interceptors.request.use(async (config) => {
  if (!isProtectedApiRequest(config.url, config.method)) {
    return config;
  }

  const token = await csrfTokenFor(requestInfo(config.url).path);
  if (token) {
    config.headers = config.headers || {};
    config.headers[CSRF_HEADER] = token;
  }
  return config;
});

axios.interceptors.response.use(
  (response) => {
    const path = requestInfo(response.config?.url).path;
    if (AUTH_LIFECYCLE_PATHS.has(path)) {
      resetCsrfToken();
    }
    return response;
  },
  (error) => {
    if (error?.response?.status === 401 && !isAttachImageApiPath(requestInfo(error.config?.url).path)) {
      resetCsrfToken();
    }
    return Promise.reject(error);
  }
);

window.fetch = async (input, init = {}) => {
  const method = init.method || (input instanceof Request ? input.method : 'GET');
  const { path } = requestInfo(input);
  let options = init;

  if (isProtectedApiRequest(input, method)) {
    const token = await csrfTokenFor(path);
    if (token) {
      const headers = new Headers(input instanceof Request ? input.headers : undefined);
      new Headers(init.headers || {}).forEach((value, key) => headers.set(key, value));
      headers.set(CSRF_HEADER, token);
      options = { ...init, headers };
    }
  }

  const response = await originalFetch(input, options);
  if (!isAttachImageApiPath(path) && (response.status === 401 || AUTH_LIFECYCLE_PATHS.has(path))) {
    resetCsrfToken();
  }
  return response;
};


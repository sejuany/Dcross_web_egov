import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import axios from 'axios';
import { AuthContext, useAuth } from '../../context/AuthContext';
import { ATTACH_IMAGE_API, ATTACH_IMAGE_LOGIN, isAttachImageApiPath } from '../../security/attachImageScope';
import { isImageManagementUser } from '../numplateapp/numplateAuth';
import NumPlateSessionStatus from '../numplateapp/NumPlateSessionStatus';

const sessionCheckError = '로그인 상태를 확인하지 못했습니다. 연결을 확인한 후 다시 시도해 주세요.';

export function AttachImageSessionProvider() {
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [expiresAt, setExpiresAt] = useState(null);
  const requestRef = useRef(null);
  const logoutPending = useRef(false);

  const login = useCallback((sessionUser, policy) => {
    requestRef.current?.abort();
    requestRef.current = null;
    setUser(sessionUser);
    setExpiresAt(policy?.rememberMe ? policy.expiresAt : null);
    setSessionError('');
    setSessionLoading(false);
  }, []);

  const checkSession = useCallback(async () => {
    if (logoutPending.current || requestRef.current) return;
    const request = new AbortController();
    requestRef.current = request;
    try {
      const { data } = await axios.get(`${ATTACH_IMAGE_API}/session`, { signal: request.signal });
      if (request.signal.aborted) return;
      if (!isImageManagementUser(data.user)) throw new Error('Unexpected session user');
      login(data.user, data.session);
    } catch (error) {
      if (request.signal.aborted) return;
      login(null);
      if (error.response?.status !== 401) {
        setSessionError(error.response?.data?.message || sessionCheckError);
      }
    }
  }, [login]);

  const retrySession = useCallback(() => {
    setSessionError('');
    setSessionLoading(true);
    checkSession();
  }, [checkSession]);

  const logout = useCallback(async () => {
    if (logoutPending.current) return;
    logoutPending.current = true;
    requestRef.current?.abort();
    requestRef.current = null;
    try {
      await axios.post(`${ATTACH_IMAGE_API}/logout`, {});
      login(null);
    } catch (error) {
      if (error.response?.status === 401) login(null);
      else setSessionError(error.response?.data?.message || '로그아웃 요청에 실패했습니다. 연결을 확인해 주세요.');
    } finally {
      logoutPending.current = false;
    }
  }, [login]);

  useEffect(() => {
    const interceptor = axios.interceptors.response.use(undefined, (error) => {
      const path = (error.config?.url || '').split('?')[0];
      if (error.response?.status === 401 && !error.config?.signal?.aborted
          && isAttachImageApiPath(path)
          && path !== `${ATTACH_IMAGE_API}/login` && path !== `${ATTACH_IMAGE_API}/session`) {
        login(null);
      }
      return Promise.reject(error);
    });
    checkSession();
    const checkVisibleSession = () => {
      if (document.visibilityState !== 'hidden') checkSession();
    };
    window.addEventListener('focus', checkVisibleSession);
    document.addEventListener('visibilitychange', checkVisibleSession);
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
      axios.interceptors.response.eject(interceptor);
      window.removeEventListener('focus', checkVisibleSession);
      document.removeEventListener('visibilitychange', checkVisibleSession);
    };
  }, [checkSession, login]);

  useEffect(() => {
    const deadline = Date.parse(expiresAt);
    if (!Number.isFinite(deadline)) return undefined;
    let timer;
    const checkDeadline = () => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) checkSession();
      else timer = setTimeout(checkDeadline, Math.min(remaining, 2_147_483_647));
    };
    checkDeadline();
    return () => clearTimeout(timer);
  }, [checkSession, expiresAt]);

  return (
    <AuthContext.Provider value={{ user, login, logout, numPlateSessionLoading: sessionLoading,
      numPlateSessionError: sessionError, retryNumPlateSession: retrySession }}>
      <Outlet />
    </AuthContext.Provider>
  );
}

export function AttachImageGuard({ children }) {
  const { user, numPlateSessionLoading, numPlateSessionError, retryNumPlateSession } = useAuth();
  if (numPlateSessionLoading || numPlateSessionError) {
    return <NumPlateSessionStatus loading={numPlateSessionLoading} error={numPlateSessionError} onRetry={retryNumPlateSession} />;
  }
  if (!isImageManagementUser(user)) return <Navigate replace to={ATTACH_IMAGE_LOGIN} />;
  return <React.Fragment key={user.login_ID || user.LOGIN_ID}>{children}</React.Fragment>;
}

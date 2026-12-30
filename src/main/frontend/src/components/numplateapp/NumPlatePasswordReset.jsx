import React, { useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import NumPlateNewPasswordField from './NumPlateNewPasswordField';
import { NEW_PASSWORD_INPUT_MAX_LENGTH, NEW_PASSWORD_RULES, validateNewPassword } from './numplatePasswordPolicy';
import './NumPlateApp.css';

export default function NumPlatePasswordReset() {
  const { hash, pathname, search } = useLocation();
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [complete, setComplete] = useState(false);

  useLayoutEffect(() => {
    // 링크 비밀값은 화면 메모리에서만 사용한다.
    if (hash && window.location.hash === hash) {
      setToken(new URLSearchParams(hash.slice(1)).get('token') || '');
      setComplete(false);
      setMessage('');
      window.history.replaceState(window.history.state, '', pathname + search);
    }
  }, [hash, pathname, search]);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const newPassword = form.get('newPassword');
    const confirmPassword = form.get('confirmPassword');
    const validationMessage = validateNewPassword(newPassword, confirmPassword);
    if (validationMessage) {
      setMessage(validationMessage);
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      await axios.post('/api/numplateapp/password/reset', { token, newPassword, confirmPassword });
      setToken('');
      setComplete(true);
    } catch (error) {
      setMessage(error.response?.data?.message || '비밀번호를 설정하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="numplate-login-page">
      <section className="numplate-login-card">
        <h1>비밀번호 설정</h1>
        {complete ? <p role="status">비밀번호를 설정했습니다. 새 비밀번호로 로그인해 주세요.</p> : (
          <p id="numplate-password-rules" className="numplate-login-guide">
            {token ? NEW_PASSWORD_RULES : '관리자에게 비밀번호 설정 링크를 요청해 주세요. 받은 링크를 열어 새 비밀번호를 설정하세요.'}
          </p>
        )}
        {token && (
          <form onSubmit={submit}>
            <NumPlateNewPasswordField disabled={saving} />
            <label><span>새 비밀번호 확인</span><input name="confirmPassword" type="password" autoComplete="new-password" maxLength={NEW_PASSWORD_INPUT_MAX_LENGTH} required disabled={saving} /></label>
            <button className="numplate-primary-button" type="submit" disabled={saving}>{saving ? '저장 중…' : '비밀번호 저장'}</button>
          </form>
        )}
        {message && <p className="numplate-login-message" role="alert">{message}</p>}
        <p><a href="/numplateapp/login" className="numplate-push-link">매니저 로그인</a></p>
      </section>
    </main>
  );
}

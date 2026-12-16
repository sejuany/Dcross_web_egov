import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import './NumPlateApp.css';

export default function NumPlatePasswordReset() {
  const { hash, pathname, search } = useLocation();
  const [token, setToken] = useState(() => new URLSearchParams(hash.slice(1)).get('token') || '');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    // 링크 비밀값은 화면 메모리에서만 사용한다.
    if (hash && window.location.hash === hash) {
      window.history.replaceState(window.history.state, '', pathname + search);
    }
  }, [hash, pathname, search]);

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const newPassword = form.get('newPassword');
    const confirmPassword = form.get('confirmPassword');
    const length = [...newPassword].length;
    if (length < 15 || length > 100 || !newPassword.trim()) {
      setMessage('비밀번호를 15~100자로 입력해 주세요.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage('새 비밀번호가 일치하지 않습니다.');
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
        <h1>매니저 비밀번호 설정</h1>
        {complete ? <p role="status">비밀번호를 설정했습니다. 새 비밀번호로 로그인해 주세요.</p> : (
          <p className="numplate-login-guide">
            {token ? '새 비밀번호를 15~100자로 설정해 주세요.' : '처음 설정하거나 비밀번호를 잊으셨다면 관리자에게 설정 링크를 요청해 주세요. 링크는 발급 후 15분 동안 한 번 사용할 수 있습니다.'}
          </p>
        )}
        {token && (
          <form onSubmit={submit}>
            <label><span>새 비밀번호</span><input name="newPassword" type="password" autoComplete="new-password" maxLength={200} required disabled={saving} /></label>
            <label><span>새 비밀번호 확인</span><input name="confirmPassword" type="password" autoComplete="new-password" maxLength={200} required disabled={saving} /></label>
            <button className="numplate-primary-button" type="submit" disabled={saving}>{saving ? '저장 중…' : '비밀번호 저장'}</button>
          </form>
        )}
        {message && <p className="numplate-login-message" role="alert">{message}</p>}
        <p><a href="/numplateapp/login" className="numplate-push-link">매니저 로그인</a></p>
      </section>
    </main>
  );
}

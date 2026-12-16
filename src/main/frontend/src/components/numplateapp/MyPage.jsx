import React, { useState } from 'react';
import axios from 'axios';
import { useAuth } from '../../context/AuthContext';
import NumPlateMessageDialog from './NumPlateMessageDialog';

export default function MyPage() {
  const { logout } = useAuth();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);

  const change = ({ target: { name, value } }) => setForm((current) => ({ ...current, [name]: value }));
  const submit = async (event) => {
    event.preventDefault();
    if (saving || changed) return;
    setMessage('');
    const length = [...form.newPassword].length;
    if (length < 15 || length > 100 || !form.newPassword.trim()) return setMessage('새 비밀번호를 15~100자로 입력해 주세요.');
    if (form.newPassword !== form.confirmPassword) return setMessage('신규 비밀번호가 일치하지 않습니다.');
    setSaving(true);
    try {
      await axios.post('/api/numplateapp/password', form);
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setChanged(true);
      setMessage('비밀번호를 변경했습니다. 다시 로그인해 주세요.');
    } catch (error) {
      setMessage(error.response?.data?.message || '비밀번호를 변경하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="numplate-process-page">
      <div className="numplate-page-title"><h1>마이페이지</h1></div>
      <form className="numplate-request-form" onSubmit={submit}>
        <label><span>현재 비밀번호</span><input name="currentPassword" type="password" maxLength={200} value={form.currentPassword} onChange={change} autoComplete="current-password" required /></label>
        <label><span>새 비밀번호 (15~100자)</span><input name="newPassword" type="password" maxLength={200} value={form.newPassword} onChange={change} autoComplete="new-password" required /></label>
        <label><span>새 비밀번호 확인</span><input name="confirmPassword" type="password" maxLength={200} value={form.confirmPassword} onChange={change} autoComplete="new-password" required /></label>
        <NumPlateMessageDialog message={message} onClose={() => setMessage('')}
          onConfirm={changed ? () => logout({ redirectTo: '/numplateapp/login' }) : undefined} />
        <button className="numplate-primary-button" type="submit" disabled={saving || changed}>{saving ? '변경 중…' : '비밀번호 변경'}</button>
      </form>
    </section>
  );
}

import React, { useState } from 'react';
import axios from 'axios';
import { useAuth } from '../../context/AuthContext';
import NumPlateMessageDialog from './NumPlateMessageDialog';
import NumPlateNewPasswordField from './NumPlateNewPasswordField';
import { NEW_PASSWORD_INPUT_MAX_LENGTH, NEW_PASSWORD_RULES, validateNewPassword } from './numplatePasswordPolicy';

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
    const validationMessage = validateNewPassword(form.newPassword, form.confirmPassword);
    if (validationMessage) return setMessage(validationMessage);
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
        <NumPlateNewPasswordField
          value={form.newPassword}
          onChange={change}
          disabled={saving || changed}
          inlineRules={NEW_PASSWORD_RULES}
        />
        <label><span>새 비밀번호 확인</span><input name="confirmPassword" type="password" maxLength={NEW_PASSWORD_INPUT_MAX_LENGTH} value={form.confirmPassword} onChange={change} autoComplete="new-password" required /></label>
        <NumPlateMessageDialog message={message} onClose={() => setMessage('')}
          onConfirm={changed ? () => logout({ redirectTo: '/numplateapp/login' }) : undefined} />
        <button className="numplate-primary-button" type="submit" disabled={saving || changed}>{saving ? '변경 중…' : '비밀번호 변경'}</button>
      </form>
    </section>
  );
}

import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import axios from 'axios';

export default function ManagerPasswordLinkDialog({ onClose }) {
  const dialogRef = useRef(null);
  const linkRef = useRef(null);
  const titleId = useId();
  const [url, setUrl] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const issue = async (event) => {
    event.preventDefault();
    if (busy || url) return;
    const phone = new FormData(event.currentTarget).get('phone');
    setBusy(true);
    setMessage('');
    try {
      const { data } = await axios.post('/api/numplate/password-setup-links', { phone });
      setUrl(data.url);
      setMessage('매니저 본인에게만 링크를 전달해 주세요. 15분 동안 한 번 사용할 수 있습니다.');
    } catch (error) {
      setMessage(error.response?.data?.message || '비밀번호 설정 링크를 발급하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setMessage('링크를 복사했습니다. 매니저 본인에게만 전달해 주세요.');
    } catch {
      linkRef.current.focus();
      linkRef.current.select();
      setMessage('선택된 링크를 직접 복사해 주세요.');
    }
  };

  return (
    <dialog ref={dialogRef} className="manager-password-link-dialog" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <h2 id={titleId}>매니저 비밀번호 설정 링크</h2>
      <p>매니저 본인 확인 후 등록된 휴대폰 번호로 발급해 주세요. 새로 발급하면 이전 링크는 폐기됩니다.</p>
      <form onSubmit={issue}>
        <label>
          <span>매니저 휴대폰 번호</span>
          <input name="phone" className="erp-input" type="tel" autoComplete="off" placeholder="01012345678"
            maxLength={20} required disabled={busy || Boolean(url)} />
        </label>
        {url && (
          <label>
            <span>발급된 링크</span>
            <input ref={linkRef} className="erp-input" value={url} readOnly />
          </label>
        )}
        {message && <p role="status">{message}</p>}
        <div className="manager-password-link-actions">
          <button type="button" className="btn-status" onClick={onClose} disabled={busy}>닫기</button>
          {url
            ? <button type="button" className="btn-status" onClick={copy}>링크 복사</button>
            : <button type="submit" className="btn-status" disabled={busy}>{busy ? '발급 중…' : '링크 발급'}</button>}
        </div>
      </form>
    </dialog>
  );
}

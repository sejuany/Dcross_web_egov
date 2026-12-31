import React, { useState } from 'react';
import axios from 'axios';
import { gf } from '../../utils/utils';
import './NumPlateSelectModal.css';

export default function Wb001PlateModal({ initial, serviceId, phone, onClose, onSelect }) {
    const [view, setView] = useState(initial);
    const [selected, setSelected] = useState('');
    const [tel, setTel] = useState(phone || '');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const count = view.rows.filter(row => row.available).length;

    const perform = async action => {
        if (busy) return;
        if (action === 'SMS' && !/^01\d{8,9}$/.test(tel.replace(/\D/g, ''))) {
            setMessage('휴대폰번호를 확인해 주세요.');
            return;
        }
        setBusy(true);
        try {
            if (action === 'SMS' && !await gf.confirm('현재 선택 가능한 차량번호를 문자로 전송하시겠습니까?')) return;
            if (action === 'SELECT' && !await gf.confirm(selected + ' 번호를 선택하시겠습니까?')) return;
            const { data } = await axios.post('/api/newcar/w/plates', {
                SERVICE_ID: serviceId, popup: view.popup, action,
                ...(action === 'SELECT' ? { number: selected } : {}),
                ...(action === 'SMS' ? { phone: tel } : {})
            });
            if (!data.success) throw new Error(data.message);
            if (action === 'CLOSE') return onClose();
            if (action === 'SELECT') return onSelect(data.data);
            if (action === 'SMS') {
                const { available, sent } = data.data;
                setView({ ...view, rows: view.rows.map(row => row.available && !available.includes(row.number)
                    ? { ...row, available: false, status: '선택 불가' } : row) });
                if (!available.includes(selected)) setSelected('');
                setMessage('선택 가능한 번호 ' + sent + '개를 문자로 전송했습니다.');
                return;
            }
            setView(data.data);
            setSelected('');
            setMessage('');
        } catch (error) {
            setMessage(error.response?.data?.message || error.message || '번호판 처리에 실패했습니다.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="modal-overlay">
            <section className="modal-container NumPlateSelect" role="dialog" aria-modal="true" aria-label="번호판 선택">
                <header className="modal-header numplate-header">
                    <div>
                        <h2>번호판 선택</h2>
                        <p>{view.canDraw ? '재조회하면 기존 번호와 겹치지 않는 새 번호 10개를 보여줍니다.'
                            : '조회 이력에서 현재 선택 가능한 번호만 문자로 전송할 수 있습니다.'}</p>
                    </div>
                    <button type="button" className="modal-close-btn" disabled={busy} onClick={() => perform('CLOSE')}>✕</button>
                </header>
                <div className="modal-body numplate-body">
                    <div className="search-row">
                        <strong>선택 가능 {count}개 / 전체 {view.rows.length}개</strong>
                        <button type="button" className="btn-search" disabled={busy} onClick={() => perform('NEXT')}>
                            {view.canDraw ? '재조회' : view.rows.length === 10 && view.direct ? '누적 번호 보기' : '상태 갱신'}
                        </button>
                    </div>
                    <div className="grid-box">
                        <table><tbody>
                            {view.rows.map(row => (
                                <tr key={row.number} className={selected === row.number ? 'selected' : ''}
                                    style={row.available ? undefined : { background: '#eee', color: '#666', cursor: 'not-allowed' }}
                                    onClick={() => !busy && row.available && setSelected(row.number)}>
                                    <td className="radio-col">
                                        <input type="radio" name="wb001-number" aria-label={row.number} checked={selected === row.number}
                                            disabled={busy || !row.available} onChange={() => setSelected(row.number)} />
                                    </td>
                                    <td>{row.number}</td>
                                    <td>{!row.available && row.status}</td>
                                </tr>
                            ))}
                        </tbody></table>
                    </div>
                    <div className="sms-row">
                        <input type="tel" aria-label="수신 휴대폰번호" placeholder="휴대폰번호 입력" value={tel}
                            disabled={busy} onChange={event => setTel(event.target.value)} />
                        <button type="button" className="btn-send" disabled={busy || !count} onClick={() => perform('SMS')}>문자발송</button>
                    </div>
                    {message && <p role="status">{message}</p>}
                </div>
                <footer className="modal-footer numplate-footer">
                    <button type="button" className="btn-close" disabled={busy} onClick={() => perform('CLOSE')}>닫기</button>
                    <button type="button" className="btn-select" disabled={busy || !selected} onClick={() => perform('SELECT')}>선택</button>
                </footer>
            </section>
        </div>
    );
}

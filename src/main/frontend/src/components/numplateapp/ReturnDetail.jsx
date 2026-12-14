import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate, useParams } from 'react-router-dom';
import NumPlateMessageDialog from './NumPlateMessageDialog';
import { NumplateImageError, toNumplateWebp } from './numplateImageUpload';

const returnPhotos = [[1, '기존 번호판'], [2, '신규 앞 번호판'], [3, '신규 뒤 번호판'], [4, '신분증'], [5, '폐번호판']];

/** 기존 DisNumplateInfoDT.do와 songjangInput.jsp의 폐번호판 촬영·등록 화면. */
export default function ReturnDetail() {
  const { serviceId } = useParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [confirmingUpload, setConfirmingUpload] = useState(false);
  const [failedPhotos, setFailedPhotos] = useState({});
  const [expandedPhoto, setExpandedPhoto] = useState(null);
  const imageButton = useRef(null);
  const imageUrl = (slot) => `/api/numplateapp/process/${encodeURIComponent(serviceId)}/images/${slot}`;

  useEffect(() => {
    const controller = new AbortController();
    setDetail(null);
    setFile(null);
    setPreview('');
    setFailedPhotos({});
    setExpandedPhoto(null);
    setMessage('');
    setConfirmingUpload(false);
    setLoading(true);
    axios.get(`/api/numplateapp/returns/${encodeURIComponent(serviceId)}`, { signal: controller.signal })
      .then(({ data }) => setDetail(data.data))
      .catch((error) => {
        if (!controller.signal.aborted) setMessage(error.response?.data?.message || '반납 처리 건을 불러오지 못했습니다.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [serviceId]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const selectPhoto = (event) => {
    const selected = event.target.files?.[0] || null;
    setFile(selected);
    setPreview(selected ? URL.createObjectURL(selected) : '');
    setMessage('');
  };

  const closePhoto = () => {
    setExpandedPhoto(null);
    imageButton.current?.focus();
  };

  const upload = async () => {
    if (!file) {
      setMessage('절단된 폐번호판 사진을 촬영하거나 선택해 주세요.');
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const body = new FormData();
      body.append('file', await toNumplateWebp(file));
      await axios.post(`/api/numplateapp/returns/${encodeURIComponent(serviceId)}/photo`, body);
      navigate('/numplateapp/returns', { replace: true });
    } catch (error) {
      setMessage(error.response?.data?.message
        || (error instanceof NumplateImageError ? error.message : '폐번호판 사진을 등록하지 못했습니다.'));
    } finally {
      setLoading(false);
    }
  };

  const messageDialog = (
    <NumPlateMessageDialog
      message={confirmingUpload ? '절단된 폐번호판 사진이 맞습니까?\n등록 후 반납목록에서 사라집니다.' : message}
      title={confirmingUpload ? '폐번호판 사진 등록 확인' : '안내'}
      cancellable={confirmingUpload}
      onConfirm={confirmingUpload ? upload : undefined}
      onClose={() => { setConfirmingUpload(false); setMessage(''); }}
    />
  );
  if (!detail) {
    return (
      <section className="numplate-process-page">
        <p className="numplate-empty" role="status">{loading ? '불러오는 중…' : '반납 처리 건을 확인할 수 없습니다.'}</p>
        {messageDialog}
      </section>
    );
  }

  return (
    <section className="numplate-process-page">
      <div className="numplate-page-title">
        <div><h1>폐번호판 사진등록</h1><span>{serviceId}</span></div>
        <button type="button" onClick={() => navigate('/numplateapp/returns')}>목록</button>
      </div>

      <section className="numplate-status-section">
        <h2>등록 사진</h2>
        <div className="numplate-status-images">
          {returnPhotos.map(([slot, label]) => (
            <div key={slot}>
              <strong>{label}</strong>
              {detail[`IMAGE${slot}_YN`] === 'Y' && !failedPhotos[slot] ? (
                <button type="button" className="numplate-image-preview" aria-label={`${label} 사진 확대`} onClick={(event) => {
                  imageButton.current = event.currentTarget;
                  setExpandedPhoto({ slot, label });
                }}>
                  <img src={imageUrl(slot)} alt={`${label} 등록 사진`} loading="lazy"
                    onError={() => setFailedPhotos((current) => ({ ...current, [slot]: true }))} />
                </button>
              ) : <span className="numplate-image-empty">{failedPhotos[slot] ? '불러오기 실패' : '미등록'}</span>}
            </div>
          ))}
        </div>
      </section>

      <div className="numplate-return-summary">
        <strong>{detail.CAR_NO || '-'}</strong>
        <span>{detail.BUY_NM || '-'}</span>
        <small>신규번호 {detail.POST_CAR_NO || '-'}</small>
      </div>
      {expandedPhoto && <button type="button" className="numplate-image-modal" aria-label={`${expandedPhoto.label} 확대 사진 닫기`}
        autoFocus onClick={closePhoto} onKeyDown={(event) => { if (event.key === 'Escape') closePhoto(); }}>
        <img src={imageUrl(expandedPhoto.slot)} alt={`${expandedPhoto.label} 확대 사진`} />
      </button>}

      <div className="numplate-return-photo">
        <h2>폐번호판 사진촬영</h2>
        <p>반드시 절단된 폐번호판 사진을 업로드하세요.<br />업로드 후 반납목록에서 사라집니다.</p>
        {preview && <img src={preview} alt="선택한 폐번호판 미리보기" />}
        <label className="numplate-photo-button">
          {file ? '다시 촬영하기' : '사진 촬영하기'}
          <input type="file" accept="image/jpeg,image/png" capture="environment" disabled={loading} onChange={selectPhoto} />
        </label>
        <button className="numplate-primary-button" type="button" onClick={() => setConfirmingUpload(true)} disabled={loading || !file}>{loading ? '등록 중…' : '폐번호판 사진 등록'}</button>
      </div>
      {messageDialog}
    </section>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import ErpSection from '../common/ErpSection';
import ErpField from '../common/ErpField';
import { useAuth } from '../../context/AuthContext';
import './NewcarRequest.css';
import './NewcarPDFUpload.css';

const resultColumns = [    
    { key: 'REGISTRATION_TYPE_NM', label: '구분' },
    { key: 'ORIGINAL_FILE_NAME', label: '파일명' },
    { key: 'CARID_NO', label: '차대번호' },
    { key: 'CAR_NM', label: '차명' },
    { key: 'BUY_AMT', label: '공급가액' },
    { key: 'OWNER_NM', label: '소유자명' },
    { key: 'REG_NO', label: '주민/법인등록번호' },
    { key: 'MADE_DT', label: '제작연월일' },
    { key: 'LAST_DT', label: '최초양도연월일' }
];

const toPreviewRow = (file, data, index) => ({
    ROW_NO: index + 1,
    SERVICE_ID: '',
    ORIGINAL_FILE_NAME: file.name,
    CARID_NO: data.carIdNo || '',
    CAR_NM: data.carName || '',
    BUY_AMT: String(data.supplyAmount || '').replace(/[^0-9]/g, ''),
    OWNER_NM: data.ownerName || '',
    REG_NO: String(data.ownerRegNo || '').replace(/[^0-9]/g, ''),
    MADE_DT: String(data.manufactureDate || '').replace(/[^0-9]/g, ''),
    LAST_DT: String(data.firstTransferDate || '').replace(/[^0-9]/g, ''),
    rawText: data.rawText || ''
});

const getCompanyId = (user) => String(
    user?.COMPANY_ID ||
    user?.companyId ||
    user?.company_ID ||
    ''
).trim().toUpperCase();

const registrationTypeOptions = [
    { value: 'PERSONAL', label: '개인' },
    { value: 'CORPORATE', label: '법인' },
    { value: 'LEASE', label: '리스' }
];

const getRegistrationTypeLabel = (value) => (
    registrationTypeOptions.find(option => option.value === value)?.label || ''
);

const NewcarPDFUpload = ({ compact = false, onClose, onCompleted } = {}) => {
    const { user } = useAuth();
    const fileInputRef = useRef(null);
    const [files, setFiles] = useState([]);
    const [rows, setRows] = useState([]);
    const [errors, setErrors] = useState([]);
    const [message, setMessage] = useState('');
    const [imageUploadEnabled, setImageUploadEnabled] = useState(false);
    useEffect(() => {
        let active = true;
        axios.get('/api/newcar/production-certificate-options').then(response => {
            if (active) setImageUploadEnabled(response.data?.success === true && response.data?.data?.imageUploadEnabled === true);
        }).catch(() => {});
        return () => { active = false; };
    }, []);
    const [extracting, setExtracting] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [registrationType, setRegistrationType] = useState('PERSONAL');

    const fileTypeLabel = imageUploadEnabled ? '제작증' : 'PDF';
    const loading = extracting || submitting;
    const companyId = getCompanyId(user);
    const canUsePdfUpload = companyId.includes('WB');
    const registrationTypeLabel = getRegistrationTypeLabel(registrationType);

    const selectedFileName = useMemo(() => {
        if (!canUsePdfUpload) {
            return 'WB 기업만 사용 가능';
        }

        if (!files.length) {
            return '선택된 파일 없음';
        }

        if (files.length === 1) {
            return files[0].name;
        }

        return `${files[0].name} 외 ${files.length - 1}건`;
    }, [canUsePdfUpload, files]);

    const handleFileChange = (event) => {
        const selectedFiles = Array.from(event.target.files || []);
        if (selectedFiles.some(file => !(imageUploadEnabled ? /\.(pdf|jpe?g|png)$/i : /\.pdf$/i).test(file.name)
                || (!/\.pdf$/i.test(file.name) && file.size > 10 * 1024 * 1024))) {
            event.target.value = ''; setFiles([]); setRows([]); setErrors([]);
            setMessage(imageUploadEnabled ? '파일당 10MB 이내의 PDF, JPG 또는 PNG를 선택해 주세요.' : '파일당 10MB 이내의 PDF를 선택해 주세요.');
            return;
        }
        setFiles(selectedFiles);
        setRows([]);
        setErrors([]);
        setMessage('');
    };

    const validateUse = () => {
        if (!canUsePdfUpload) {
            setMessage('제작증 업로드는 WB 기업만 사용할 수 있습니다.');
            return false;
        }
        return true;
    };

    const handleRegistrationTypeChange = (event) => {
        const nextValue = event.target.value;
        const nextLabel = getRegistrationTypeLabel(nextValue);
        setRegistrationType(nextValue);
        setRows(prevRows => prevRows.map(row => ({
            ...row,
            REGISTRATION_TYPE_NM: nextLabel
        })));
    };

    const handleExtract = async () => {
        if (!validateUse()) {
            return;
        }

        if (!files.length) {
            setMessage(`${fileTypeLabel} 파일을 선택해 주세요.`);
            return;
        }

        setExtracting(true);
        setRows([]);
        setErrors([]);
        setMessage('');

        const extractedRows = [];
        const extractErrors = [];

        try {
            for (let index = 0; index < files.length; index += 1) {
                const file = files[index];
                const formData = new FormData();
                formData.append('file', file);

                const response = await axios.post('/api/newcar/pdf-extract', formData, {
                    headers: {
                        'Content-Type': 'multipart/form-data'
                    }
                });

                if (!response.data?.success) {
                    extractErrors.push({
                        row: index + 1,
                        fileName: file.name,
                        carIdNo: '',
                        errors: [response.data?.message || `${fileTypeLabel} 추출에 실패했습니다.`]
                    });
                    continue;
                }

                extractedRows.push({
                    ...toPreviewRow(file, response.data.data || {}, index),
                    REGISTRATION_TYPE_NM: registrationTypeLabel
                });
            }

            setRows(extractedRows);
            setErrors(extractErrors);

            if (extractErrors.length) {
                setMessage(`일부 ${fileTypeLabel} 추출에 실패했습니다. 오류 내용을 확인해 주세요.`);
            } else {
                setMessage(`${extractedRows.length}건의 ${fileTypeLabel} 추출이 완료되었습니다. 결과 확인 후 신청해 주세요.`);
            }
        } catch (error) {
            setMessage(error.response?.data?.message || `${fileTypeLabel} 추출 중 오류가 발생했습니다.`);
        } finally {
            setExtracting(false);
        }
    };

    const handleSubmit = async () => {
        if (!validateUse()) {
            return;
        }

        if (!files.length) {
            setMessage(`${fileTypeLabel} 파일을 선택해 주세요.`);
            return;
        }

        if (!rows.length) {
            setMessage(`먼저 ${fileTypeLabel} 추출을 실행해 주세요.`);
            return;
        }

        const formData = new FormData();
        files.forEach(file => formData.append('files', file));
        formData.append('registrationType', registrationType);

        setSubmitting(true);
        setErrors([]);
        setMessage('');

        try {
            const response = await axios.post('/api/newcar/pdf-upload', formData, {
                headers: {
                    'Content-Type': 'multipart/form-data'
                }
            });

            if (!response.data?.success) {
                setMessage(response.data?.message || `${fileTypeLabel} 업로드 신청에 실패했습니다.`);
                return;
            }

            const data = response.data.data || {};
            setRows(data.rows || []);
            setErrors(data.errors || []);

            if (data.success) {
                setMessage(`${data.insertCount || 0}건의 제작증 업로드 신청이 완료되었습니다.`);
                onCompleted?.(data);
            } else {
                setMessage('검증 오류가 있어 신규등록 저장을 중단했습니다. 오류 내용을 확인해 주세요.');
            }
        } catch (error) {
            setMessage(error.response?.data?.message || `${fileTypeLabel} 업로드 신청 중 오류가 발생했습니다.`);
        } finally {
            setSubmitting(false);
        }
    };

    const handleReset = () => {
        setFiles([]);
        setRows([]);
        setErrors([]);
        setMessage('');

        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    return (
        <div className={`new-reg-container pdf-upload-container${compact ? ' pdf-upload-container-compact' : ''}`}>
            <div className="erp-toolbar">
                <div className="toolbar-left">
                    <span className="toolbar-title">제작증 업로드</span>
                </div>
                <div className="toolbar-right">
                    <button type="button" className="btn-erp light" onClick={handleReset} disabled={loading}>
                        초기화
                    </button>
                    {onClose && (
                        <button type="button" className="btn-erp light" onClick={onClose} disabled={loading}>
                            닫기
                        </button>
                    )}
                </div>
            </div>

            <div className="pdf-upload-content">
                <ErpSection title={`${fileTypeLabel} 파일`}>
                    <div className="erp-row">
                        <ErpField label="구분" span={5}>
                            <div className="pdf-registration-type-control">
                                {registrationTypeOptions.map(option => (
                                    <label
                                        key={option.value}
                                        className={`pdf-registration-type-option${registrationType === option.value ? ' selected' : ''}`}
                                    >
                                        <input
                                            type="radio"
                                            name="pdfRegistrationType"
                                            value={option.value}
                                            checked={registrationType === option.value}
                                            onChange={handleRegistrationTypeChange}
                                            disabled={loading || !canUsePdfUpload}
                                        />
                                        <span>{option.label}</span>
                                    </label>
                                ))}
                            </div>
                        </ErpField>
                        <ErpField label={imageUploadEnabled ? "제작증 파일" : "제작증 PDF"} span={7}>
                            <div className="pdf-file-control">
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept={imageUploadEnabled ? "application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png" : "application/pdf,.pdf"}
                                    multiple
                                    className="pdf-file-input"
                                    onChange={handleFileChange}
                                    disabled={loading || !canUsePdfUpload}
                                />
                                <span className="pdf-file-name">{selectedFileName}</span>
                                <button
                                    type="button"
                                    className="pdf-file-trigger"
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={loading || !canUsePdfUpload}
                                >
                                    파일 선택
                                </button>
                                <button type="button" className="btn-erp sm pdf-action-button" onClick={handleExtract} disabled={loading || !canUsePdfUpload}>
                                    {extracting ? '추출중' : `${fileTypeLabel} 추출`}
                                </button>
                                <button type="button" className="btn-erp sm pdf-action-button primary" onClick={handleSubmit} disabled={loading || !canUsePdfUpload || !rows.length}>
                                    {submitting ? '신청중' : '신청'}
                                </button>
                                
                            </div>
                        </ErpField>
                    </div>
                </ErpSection>

                {!canUsePdfUpload && (
                    <div className="pdf-upload-message warn">
                        제작증 업로드는 WB 기업만 사용할 수 있습니다.
                    </div>
                )}

                {message && (
                    <div className={`pdf-upload-message ${errors.length ? 'warn' : 'success'}`}>
                        {message}
                    </div>
                )}

                {errors.length > 0 && (
                    <ErpSection title="검증 오류">
                        <div className="pdf-result-table-wrap">
                            <table className="pdf-result-table">
                                <thead>
                                    <tr>
                                        <th>순번</th>
                                        <th>파일명</th>
                                        <th>차대번호</th>
                                        <th>오류내용</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {errors.map(error => (
                                        <tr key={`${error.row}-${error.fileName}`}>
                                            <td>{error.row}</td>
                                            <td className="text-left">{error.fileName}</td>
                                            <td>{error.carIdNo}</td>
                                            <td className="text-left">{(error.errors || []).join(', ')}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </ErpSection>
                )}

                <ErpSection title="처리 결과">
                    <div className="pdf-result-table-wrap">
                        <table className="pdf-result-table">
                            <thead>
                                <tr>
                                    {resultColumns.map(column => (
                                        <th key={column.key}>{column.label}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {rows.length === 0 ? (
                                    <tr>
                                        <td colSpan={resultColumns.length}>처리 결과가 없습니다.</td>
                                    </tr>
                                ) : (
                                    rows.map((row, rowIndex) => (
                                        <tr key={`${row.SERVICE_ID || row.CARID_NO || rowIndex}-${rowIndex}`}>
                                            {resultColumns.map(column => (
                                                <td key={column.key} className={['ORIGINAL_FILE_NAME', 'CAR_NM', 'OWNER_NM'].includes(column.key) ? 'text-left' : ''}>
                                                    {row[column.key] || ''}
                                                </td>
                                            ))}
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </ErpSection>
            </div>
        </div>
    );
};

export default NewcarPDFUpload;

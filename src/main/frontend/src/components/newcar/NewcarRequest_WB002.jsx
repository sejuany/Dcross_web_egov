import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { AgGridReact } from 'ag-grid-react';
import { ModuleRegistry, AllCommunityModule } from 'ag-grid-community';
import 'ag-grid-community/styles/ag-theme-alpine.css';
import { useTabs } from '../../context/TabContext';
import { gf } from '../../utils/utils';
import ErpField from '../common/ErpField';
import ErpSection from '../common/ErpSection';
import CommonSelect from '../common/CommonSelect';
import AddressSearchModal from '../common/AddressSearchModal';
import NumberPlateModal from './NumPlateSelectModal';
import NewCarReceiptModal from './NewCarReceiptModal';
import BondReceiptModal from './BondReceiptModal';
import WaNewcarAttachModal from '../../wa/pages/newcar/WaNewcarAttachModal';
import { initialOwnerInfo1 } from './newcarInitial';
import { applyWB002Charges, calculateWEstimate, canEditW, estimateWInputs, exemptionWGrade, fieldLabels, formatWBusinessNo, formatWPhoneNo, gradeTargets, normalizeWData, pdfWChanges, requiredWFields, validateW } from './newcarRequestWB002';
import { EXEMPTION_GRADE_CODES_BY_TARGET, formatAmount } from '../../wa/pages/newcar/newcarAmountCalculator';
import './NewcarRequest_WB002.css';

const REQUEST_PATH = '/newcar/newcar-request-wb002';
const LIST_PATH = '/newcar/newcar-list-w';
const payLabels = { ACQ: '취득세', BFEE: '채권취급수수료', BOND: '채권', FEE: '등록수수료', INJI: '인지세', SPARE: '예비비', STAMP: '증지대', TNUM: '번호판대', UNUM: '번호판대행', UREG: '등록면허세' };
const codeGroups = ['SGB', 'PR_ST', 'JG_ST', 'TASK', 'BOND', 'NTTCD', 'NTTGR', 'NTWHO', 'REGGB', 'NUMGB', 'NUMST', 'PAYST', 'PAYME', 'BANK', 'FUEL', 'NHOLE', 'NSEAL', 'CARM', 'TUSE'];
const productionCertificateFields = ['CARID_NO', 'CAR_NM', 'BUY_AMT', 'OWNER_NM', 'REG_GB', 'REG_NO', 'ADDRESS', 'MADE_DT'];
const certificateVehicleFields = ['CAR_NM', 'CARID_NO', 'BUY_AMT', 'MADE_DT', 'REGIST_DATE'];
const certificateOwnerFields = ['OWNER_NM', 'REG_GB', 'REG_NO', 'RATIO_NO', 'ADDRESS', 'ADDRESS_DT', 'POST_NO'];
const certificateJointFields = ['DEBTOR_NM', 'DEBTOR_GB', 'DEBTOR_REG_NO', 'DEBTOR_RATIO', 'DEBTOR_ADDR', 'DEBTOR_ADDR_DT', 'DEBTOR_ROAD_CD'];
const certificateLabels = { CAR_NM: '차명', OWNER_NM: '성명 / 상호', DEBTOR_NM: '성명 / 상호', DEBTOR_GB: '등록구분', DEBTOR_REG_NO: '등록번호',
    RATIO_NO: '소유 비율', DEBTOR_RATIO: '소유 비율', ADDRESS: '주소', DEBTOR_ADDR: '주소', ADDRESS_DT: '상세주소',
    DEBTOR_ADDR_DT: '상세주소', POST_NO: '우편번호', DEBTOR_ROAD_CD: '우편번호', MADE_DT: '최초등록일' };
const previewValue = (name, value, codes) => {
    if (value === null || value === undefined || value === '') return '-';
    if (['REG_GB', 'DEBTOR_GB'].includes(name)) return { R: '개인', B: '법인' }[value] || value;
    if (['REG_NO', 'DEBTOR_REG_NO'].includes(name)) return gf.formatRegNo(String(value).replace(/\D/g, ''));
    if (name === 'FUEL_CD') return (codes.FUEL || []).find(row => String(row.CODE_ID).toLowerCase() === String(value).toLowerCase())?.CODE_NM || value;
    if (name.endsWith('_YN')) return { Y: '예', N: '아니오' }[value] || value;
    if (['RATIO_NO', 'DEBTOR_RATIO'].includes(name)) return `${value}%`;
    const unit = { BUY_AMT: '원', CAR_CC: 'cc', GETIN_NO: '명', LENGTH: 'mm', WIDTH: 'mm', HEIGHT: 'mm', MAX_CAP: 'kg', TOTAL_CAP: 'kg' }[name];
    if (unit) return `${formatAmount(value)} ${unit}`;
    return value;
};
ModuleRegistry.registerModules([AllCommunityModule]);
const paymentColumns = [
    { headerName: '결제종류', field: 'PAY_KD', width: 170, valueFormatter: p => payLabels[p.value] || p.value },
    { headerName: '전자납부번호(가상계좌)', field: 'VBANK_NO', flex: 1, minWidth: 240 },
    { headerName: '결제여부', field: 'PAY_OP', width: 140, valueFormatter: p => p.value === 'Y' ? '납부' : '미납' },
    { headerName: '예상금액', field: 'PRE_PAY_AMT', hide: true, width: 130, cellClass: 'ag-right-cell', valueFormatter: p => Number(p.value || 0).toLocaleString() },
    { headerName: '결제금액', field: 'PAY_AMT', width: 150, cellClass: 'ag-right-cell', valueFormatter: p => Number(p.value || 0).toLocaleString() },
    { headerName: '결제상태', field: 'PAY_ST', width: 140, valueFormatter: p => p.value === 'Y' ? '입금' : '미입금' },
    { headerName: '결제일시', field: 'PAY_DT', width: 220, valueFormatter: p => p.value || '-' }
];

const NewcarRequest_WB002 = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const { tabs, activeTabId, removeTab, addTab, switchTab } = useTabs();
    const [data, setData] = useState(() => normalizeWData());
    const [codes, setCodes] = useState({});
    const [tab, setTab] = useState('owner');
    const [leaseType, setLeaseType] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [imageUploadEnabled, setImageUploadEnabled] = useState(false);
    useEffect(() => {
        let active = true;
        axios.get('/api/newcar/production-certificate-options').then(response => {
            if (active) setImageUploadEnabled(response.data?.success === true && response.data?.data?.imageUploadEnabled === true);
        }).catch(() => {});
        return () => { active = false; };
    }, []);
    const [modal, setModal] = useState('');
    const [secondOwner, setSecondOwner] = useState(false);
    const [addressTarget, setAddressTarget] = useState(null);
    const [certificate, setCertificate] = useState(null);
    const [preview, setPreview] = useState(null);
    const [estimatePreview, setEstimatePreview] = useState(null);
    const [confirmedEstimate, setConfirmedEstimate] = useState(null);
    const [paperUrl, setPaperUrl] = useState('');
    const loadedKey = useRef('');
    const loadedData = useRef(null);
    const savingRef = useRef(false);
    const formRef = useRef(null);
    const fileRef = useRef(null);
    const domainList = useId();
    const { dsService: service, dsNewCar: car, dsCarNoDetach: detach, dsTaxReceipt: tax } = data;
    const editable = canEditW(service) && data.dsUserInfo.COMPANY_ID === 'WB002' && !busy;
    const required = requiredWFields(data);
    const jointRequired = Number(car.RATIO_NO) < 100;
    const selectedBranch = (data.dsBranchList || []).find(row => row.COMPANY_ID === service.COMPANY_ID && row.BRANCH_ID === service.BRANCH_ID);
    useEffect(() => {
        if (!editable) return;
        setData(previous => {
            const payments = applyWB002Charges(previous.dsNewCar, previous.dsPaymentList, previous.dsWorkCp, previous.dsService.REQUEST_DT);
            if (payments === previous.dsPaymentList) return previous;
            const total = payments.reduce((sum, row) => sum + (row.PAY_KD === 'ACQ' && previous.dsNewCar.CARD_YN === 'Y' ? 0 : Number(row.PAY_AMT || 0)), 0);
            return { ...previous, dsPaymentList: payments, dsNewCar: { ...previous.dsNewCar, TOTAL_AMT: total, PREREG_AMT: total } };
        });
    }, [editable, service.REQUEST_DT, car.BASE_ADDRESS, car.NUMPLATE_GB, car.CARD_YN, data.dsPaymentList, data.dsWorkCp]);
    const update = (key, name, value) => setData(previous => ({ ...previous, [key]: { ...previous[key], [name]: value,
        ...(key === 'dsNewCar' && name === 'NTAX_TRGET_CD' ? { NTAX_TRGET_GR_CD: exemptionWGrade(value, previous.dsNewCar.NTAX_TRGET_GR_CD) } : {}) } }));

    const load = useCallback(async (id = '') => {
        setBusy(true); setMessage('');
        try {
            const response = await axios.get(id ? `/api/newcar/detail/${encodeURIComponent(id)}` : '/api/newcar/init');
            if (!response.data?.success) throw new Error(response.data?.message || '신청 정보를 불러오지 못했습니다.');
            const next = normalizeWData(gf.formatDateFields(response.data.data));
            if (next.dsUserInfo.COMPANY_ID !== 'WB002') throw new Error('WB002 담당자만 사용할 수 있습니다.');
            setData(next); setSecondOwner(Boolean(next.dsOwnerInfo1.DEBTOR_NM || Number(next.dsOwnerInfo1.DEBTOR_RATIO) > 0));
            setLeaseType('');
            loadedData.current = next;
            setCertificate(null); setPreview(null);
            setEstimatePreview(null); setConfirmedEstimate(null);
            return true;
        } catch (error) { setMessage(error.response?.data?.message || error.message || '조회 중 오류가 발생했습니다.'); return false; }
        finally { setBusy(false); }
    }, []);
    useEffect(() => {
        let active = true;
        gf.getCodes(codeGroups).then(result => { if (active) setCodes(result); })
            .catch(() => { if (active) setMessage('공통코드를 불러오지 못했습니다. 새로고침 후 다시 확인해 주세요.'); });
        return () => { active = false; };
    }, []);
    useEffect(() => {
        return () => { if (paperUrl) URL.revokeObjectURL(paperUrl); };
    }, [paperUrl]);
    useEffect(() => {
        if (location.pathname !== REQUEST_PATH) return;
        const id = location.state?.receiptNo || '';
        const key = `${id}:${location.state?.detailOpenKey || ''}`;
        if (loadedKey.current === key) return;
        loadedKey.current = key; load(id);
    }, [location.pathname, location.state?.receiptNo, location.state?.detailOpenKey, load]);
    const focusError = error => {
        setMessage(error.message);
        if (error.key === 'dsTaxReceipt') setModal('tax'); else setTab('owner');
        window.setTimeout(() => {
            const target = formRef.current?.querySelector(`[data-record="${error.key}"][name="${error.name}"]`);
            target?.scrollIntoView?.({ block: 'center' }); target?.focus();
        }, 0);
    };
    const save = async (action = 'SAVE', supplied = data) => {
        if (savingRef.current || !editable) return false;
        const error = action === 'DELETE' ? null : validateW(supplied, action);
        if (error) { focusError(error); return false; }
        if (action !== 'SAVE' && !await gf.confirm(action === 'DELETE' ? '신청건을 삭제하시겠습니까?' : '입력한 내용으로 신청하시겠습니까?')) return false;
        if (savingRef.current) return false;
        savingRef.current = true; setBusy(true); setMessage('');
        try {
            if (action === 'DELETE' && car.REQ_CAR_NO && await gf.confirm(`선택한 번호판 ${car.REQ_CAR_NO}도 미사용 처리하시겠습니까?`)) {
                await axios.post('/api/newcar/updateNumplateUseYn', { serviceId: service.SERVICE_ID, carNo: car.REQ_CAR_NO });
                update('dsNewCar', 'REQ_CAR_NO', '');
            }
            const request = JSON.parse(JSON.stringify(supplied));
            // 표시용 구분 문자는 제거하되 계좌·등록번호의 앞자리 0은 유지한다.
            for (const key of ['dsNewCar', 'dsOwnerInfo', 'dsOwnerInfo1', 'dsTaxReceipt']) {
                const fields = key === 'dsNewCar' ? ['REG_NO', 'BIZ_NO', 'MPHONE_NO', 'TEL_NO', 'PAY_HP_NO', 'RETURN_NO']
                    : key === 'dsTaxReceipt' ? ['REG_NO', 'PHONE_NO'] : ['DEBTOR_REG_NO', 'DEBTOR_BIZ_NO', 'DEBTOR_TEL_NO', 'DEBTOR_MPHONE_NO'];
                fields.forEach(name => { if (request[key][name] != null) request[key][name] = String(request[key][name]).replace(/\D/g, ''); });
            }
            const body = new FormData();
            body.append('request', new Blob([JSON.stringify(request)], { type: 'application/json' })); body.append('action', action);
            if (certificate && action !== 'DELETE') body.append('productionCertificate', certificate);
            const response = await axios.post('/api/newcar/w/process', body);
            if (!response.data?.success || Number(response.data?.data?.RESULT_CD) < 0) throw new Error(response.data?.data?.MESSAGE || '처리를 완료하지 못했습니다.');
            const id = response.data.data.SERVICE_ID;
            setData(previous => ({ ...previous, dsService: { ...previous.dsService, SERVICE_ID: id } }));
            setCertificate(null);
            loadedKey.current = `${id}:`; navigate(REQUEST_PATH, { replace: true, state: { receiptNo: id } });
            const refreshed = await load(id);
            if (refreshed && action === 'SAVE' && confirmedEstimate
                && JSON.stringify(confirmedEstimate.inputs) === JSON.stringify(estimateWInputs(loadedData.current.dsNewCar))) setConfirmedEstimate(confirmedEstimate);
            setMessage(refreshed ? (action === 'REQUEST' ? '신청되었습니다.' : action === 'DELETE' ? '삭제되었습니다.' : '저장되었습니다.')
                : '처리는 완료됐지만 다시 조회하지 못했습니다. 새로고침해 주세요.');
            return true;
        } catch (error) { setMessage(error.response?.data?.message || error.message || '처리 중 오류가 발생했습니다.'); return false; }
        finally { savingRef.current = false; setBusy(false); }
    };
    const selectPdf = async event => {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file || !editable) return;
        if (!(imageUploadEnabled ? /\.(pdf|jpe?g|png)$/i : /\.pdf$/i).test(file.name) || file.size > 10 * 1024 * 1024) { setMessage(imageUploadEnabled ? '10MB 이내의 PDF, JPG 또는 PNG 한 개를 선택해 주세요.' : '10MB 이내의 PDF 한 개를 선택해 주세요.'); return; }
        setBusy(true); setMessage('');
        try {
            const body = new FormData(); body.append('file', file);
            const response = await axios.post('/api/newcar/pdf-extract', body);
            if (!response.data?.success) throw new Error(response.data?.message || '제작증 추출에 실패했습니다.');
            const values = pdfWChanges(car, response.data.data || {});
            setPreview({ file, values }); setModal('pdf');
        } catch (error) { setMessage(error.response?.data?.message || error.message || 'PDF를 읽지 못했습니다.'); }
        finally { setBusy(false); }
    };
    const showEstimate = async () => {
        if (!editable) return;
        setBusy(true); setMessage('');
        try { setEstimatePreview(await calculateWEstimate(data, codes)); setModal('estimate'); }
        catch (error) { setMessage(error.response?.data?.message || error.message || '예상금액을 계산하지 못했습니다.'); }
        finally { setBusy(false); }
    };
    const showNumber = async () => {
        if (!service.SERVICE_ID) { setMessage('저장 후 번호를 선택할 수 있습니다.'); return; }
        if (!car.NUMPLATE_GB) { focusError({ key: 'dsNewCar', name: 'NUMPLATE_GB', message: '번호판 종류를 선택해 주세요.' }); return; }
        let next = data;
        if (car.REQ_CAR_NO) {
            if (!await gf.confirm(`선택된 번호 ${car.REQ_CAR_NO}를 해제하고 다시 선택하시겠습니까?`)) return;
            try {
                await axios.post('/api/newcar/updateNumplateUseYn', { serviceId: service.SERVICE_ID, carNo: car.REQ_CAR_NO });
                next = { ...data, dsNewCar: { ...car, REQ_CAR_NO: '' } }; setData(next);
            }
            catch { setMessage('기존 번호를 해제하지 못했습니다.'); return; }
        }
        const previous = loadedData.current;
        const changed = ['CARID_NO', 'NUMPLATE_GB', 'TASK_CD'].some(key => previous?.dsNewCar[key] !== car[key])
            || ['HOLE_YN', 'SEAL_YN'].some(key => previous?.dsCarNoDetach[key] !== detach[key]);
        if (changed && (!await gf.confirm('번호선택 조건이 변경되었습니다. 작성 내용을 저장한 뒤 번호를 조회하시겠습니까?') || !await save('SAVE', next))) return;
        setModal('number');
    };
    const showPaper = async () => {
        if (!service.SERVICE_ID) { setMessage('저장된 신청건의 등록증을 확인할 수 있습니다.'); return; }
        setBusy(true);
        try {
            const response = await axios.get('/api/newcar/w/carpaper', { params: { serviceId: service.SERVICE_ID }, responseType: 'blob' });
            setPaperUrl(URL.createObjectURL(response.data)); setModal('paper');
        } catch (error) {
            let text = '등록증 파일이 준비되지 않았거나 조회 권한이 없습니다.';
            if (error.response?.data?.text) { try { text = JSON.parse(await error.response.data.text()).message || text; } catch {} }
            setMessage(text);
        } finally { setBusy(false); }
    };
    const selectAddress = address => {
        const { key, prefix } = addressTarget;
        const fields = prefix === 'OWNER' ? ['ADDRESS', 'ADDRESS_DT', 'POST_NO', 'BUBJUNG_CD']
            : prefix === 'BASE' ? ['BASE_ADDRESS', 'BASE_ADDRESS_DT', 'BASE_POST_NO', 'BASE_BUBJUNG_CD']
            : prefix === 'CARP' ? ['CARP_ADDRESS', 'CARP_ADDRESS_DT', 'CARP_POST_NO']
            : prefix === 'TAX' ? ['ADDR', 'ADDR_DT', 'POST_NO'] : ['DEBTOR_ADDR', 'DEBTOR_ADDR_DT', 'DEBTOR_ROAD_CD'];
        const values = [address.ADDR, address.ADDR_DT, address.POST_NO, address.BUBJUNG_CD];
        const patch = Object.fromEntries(fields.map((name, index) => [name, values[index] || '']));
        if (['OWNER', 'BASE'].includes(prefix) && ['B', 'C'].includes(car.REG_GB)) patch[prefix === 'OWNER' ? 'ADDR_INFO' : 'ADDR_INFO2'] =
            `${address.ROAD_CD || ''}þ${String(address.BUBJUNG_CD || '').substring(0, 8)}00þ${address.HJD_CD || ''}þ${address.JIHA_YN || '0'}þ${address.BUILDB_NO || '0'}þ${address.BUILDS_NO || '0'}þ${address.ADDR_DT || ''}þ`;
        setData(previous => ({ ...previous, [key]: { ...previous[key], ...patch } })); setAddressTarget(null);
    };
    const goList = () => {
        const existing = tabs.find(item => item.path === LIST_PATH);
        if (existing) switchTab(existing.id); else addTab('newcar-list-w', '신규신청현황(W)', LIST_PATH);
    };
    const updateEmail = (part, value) => {
        const pieces = (car.CARP_MAIL || '').split('@');
        pieces[part] = value.replace(/[@\s]/g, '');
        update('dsNewCar', 'CARP_MAIL', (pieces[0] || pieces[1]) ? `${pieces[0] || ''}@${pieces[1] || ''}` : '');
    };
    const control = (key, name, label = fieldLabels[name], options = {}) => {
        const { group, readOnly = false, type = 'text', options: selectOptions, disabled = false, textClass, className = '', inputWidth } = options;
        const needed = required.some(([record, fieldName]) => record === key && fieldName === name);
        const isAuto = key === 'dsNewCar' && productionCertificateFields.includes(name);
        const value = data[key]?.[name] ?? '';
        const registration = ['REG_NO', 'DEBTOR_REG_NO'].includes(name);
        const business = ['BIZ_NO', 'DEBTOR_BIZ_NO'].includes(name) || (registration && (key === 'dsTaxReceipt'
            || data[key]?.[key === 'dsNewCar' ? 'REG_GB' : 'DEBTOR_GB'] === 'C'));
        const phone = ['MPHONE_NO', 'TEL_NO', 'DEBTOR_TEL_NO', 'PAY_HP_NO', 'PHONE_NO'].includes(name);
        const numeric = registration || business || phone;
        const filteredOptions = group === 'REGGB'
            ? (selectOptions || codes.REGGB || []).filter(row => !['사업자', '기타'].includes(row.CODE_NM)) : selectOptions;
        const props = { name, 'aria-label': label, 'data-record': key,
            value: business ? formatWBusinessNo(value) : registration ? gf.formatRegNo(String(value).replace(/\D/g, ''))
                : phone ? formatWPhoneNo(value) : ['BUY_AMT', 'TOTAL_AMT', 'RT_AMT'].includes(name) && value !== '' ? Number(value).toLocaleString() : value,
            className: `erp-input ${needed ? 'w-required' : ''} ${isAuto ? 'w-auto' : ''} ${className}`,
            style: inputWidth ? { width: inputWidth, flex: `0 1 ${inputWidth}`, minWidth: 0 } : undefined,
            inputMode: numeric ? 'numeric' : undefined,
            onKeyDown: numeric ? event => {
                const input = event.target;
                const start = input.selectionStart;
                if (input.readOnly || start !== input.selectionEnd) return;
                if (event.key === 'Backspace' && input.value[start - 1] === '-') input.setSelectionRange(start - 1, start - 1);
                if (event.key === 'Delete' && input.value[start] === '-') input.setSelectionRange(start + 1, start + 1);
            } : undefined,
            onChange: event => {
                let value = event.target.value;
                if (name === 'CARID_NO') value = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17);
                if (name === 'BUY_AMT') value = value.replace(/[^0-9]/g, '');
                if (numeric) {
                    const input = event.target;
                    const before = value.slice(0, input.selectionStart).replace(/\D/g, '').length;
                    value = value.replace(/\D/g, '');
                    value = value.slice(0, business ? 10 : registration ? 13 : value.startsWith('02') ? 10 : 11);
                    requestAnimationFrame(() => {
                        let cursor = 0, count = 0;
                        while (cursor < input.value.length && count < before) {
                            if (/\d/.test(input.value[cursor])) count++;
                            cursor++;
                        }
                        input.setSelectionRange(cursor, cursor);
                    });
                }
                update(key, name, value);
            } };
        if (textClass) return <span aria-label={label} className={`${textClass} ${isAuto ? 'w-auto' : ''}`}>{value}</span>;
        return group ? <CommonSelect {...props} codes={codes} groupId={group} options={filteredOptions} disabled={readOnly || disabled || !editable} />
            : <input {...props} type={phone ? 'tel' : type} readOnly={readOnly || disabled || !editable}
                maxLength={name === 'CARID_NO' ? 17 : business ? 12 : registration ? 14 : phone ? 13 : undefined} />;
    };
    const field = (key, name, label = fieldLabels[name], options = {}) => {
        // span은 12칸 비율, labelWidth는 라벨, inputWidth는 입력칸의 너비다.
        const { span = 3, labelWidth = '100px', before, after } = options;
        return <ErpField key={`${key}.${name}.${label}`} label={label} span={span} labelWidth={null} style={{ '--erp-label-width': labelWidth }}>
            {before}{control(key, name, label, options)}{after}
        </ErpField>;
    };
    const addressFields = (key, prefix, label) => {
        const names = prefix === 'OWNER' ? ['ADDRESS', 'ADDRESS_DT'] : prefix === 'BASE' ? ['BASE_ADDRESS', 'BASE_ADDRESS_DT']
            : prefix === 'CARP' ? ['CARP_ADDRESS', 'CARP_ADDRESS_DT'] : prefix === 'TAX' ? ['ADDR', 'ADDR_DT'] : ['DEBTOR_ADDR', 'DEBTOR_ADDR_DT'];
        const disabled = !editable || (key.startsWith('dsOwnerInfo') && !jointRequired);
        return <div className="erp-row" key={`${key}.${prefix}`}>{field(key, names[0], label, {
            span: 12, readOnly: true, className: 'text-left',
            before: ['BASE', 'CARP', 'JOINT'].includes(prefix) && <input type="checkbox" style={{ margin: '0 5px' }}
                    aria-label={prefix === 'JOINT' ? `${label}를 사용본거지와 동일하게` : `${label}를 소유자주소와 동일하게`} disabled={disabled}
                    onChange={event => { if (event.target.checked) setData(previous => prefix === 'JOINT' ? { ...previous,
                        [key]: { ...previous[key], DEBTOR_ADDR: previous.dsNewCar.BASE_ADDRESS,
                            DEBTOR_ADDR_DT: previous.dsNewCar.BASE_ADDRESS_DT, DEBTOR_ROAD_CD: previous.dsNewCar.BASE_POST_NO }
                    } : { ...previous,
                        dsNewCar: { ...previous.dsNewCar, ...(prefix === 'BASE' ? {
                            BASE_ADDRESS: previous.dsNewCar.ADDRESS, BASE_ADDRESS_DT: previous.dsNewCar.ADDRESS_DT,
                            BASE_POST_NO: previous.dsNewCar.POST_NO, BASE_BUBJUNG_CD: previous.dsNewCar.BUBJUNG_CD, ADDR_INFO2: previous.dsNewCar.ADDR_INFO
                        } : { CARP_ADDRESS: previous.dsNewCar.ADDRESS, CARP_ADDRESS_DT: previous.dsNewCar.ADDRESS_DT, CARP_POST_NO: previous.dsNewCar.POST_NO }) } }); }} />,
            after: <>{control(key, names[1], `${label} 상세`, { disabled, className: 'text-left' })}
                <button type="button" className="btn-erp sm light" disabled={disabled} onClick={() => setAddressTarget({ key, prefix })}>주소 검색</button>
            </>
        })}</div>;
    };
    // 엑셀 표시용 항목은 값 정의 전까지 데이터셋과 연결하지 않는다.
    const pendingField = (label, span) => <ErpField label={label} span={span} labelWidth={null}>
        <input className="erp-input" aria-label={label} value="" readOnly />
    </ErpField>;
    const jointPanel = (key, index) => <ErpSection title={`공동 소유자 정보${index ? ' (2)' : ''}`} titleExtra={!index && <label className="tab-checkbox-label"><input type="checkbox" checked={secondOwner} disabled={!editable || !jointRequired} onChange={async event => {
        const checked = event.target.checked;
        if (!checked && !await gf.confirm('두 번째 공동소유자 정보를 지우시겠습니까?')) return;
        setSecondOwner(checked); if (!checked) setData(previous => ({ ...previous, dsOwnerInfo1: { ...initialOwnerInfo1 } }));
    }} /> 공동소유자 2명</label>} className="owner-panel owner-co-panel" key={key}>
        <div className="erp-row">
            {field(key, 'DEBTOR_NM', index ? '공동소유자명(2)' : '공동소유자명', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
            {field(key, 'DEBTOR_REG_NO', '공동소유자 등록번호', { labelWidth: '125px', span: 6, disabled: !jointRequired,
                before: control(key, 'DEBTOR_GB', '등록구분', {group: 'REGGB', inputWidth: '80px', disabled: !jointRequired }) })}
        </div><div className="erp-row">
            {field(key, 'DEBTOR_RATIO', '공동소유자 비율(%)', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
            {data[key].DEBTOR_GB === 'B' && field(key, 'DEBTOR_BIZ_NO', '사업자번호', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
            {field(key, 'DEBTOR_TEL_NO', '전화번호', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
        </div>{addressFields(key, 'JOINT', '공동소유자 주소')}
    </ErpSection>;

    return <div className="new-reg-container newcar-request-w newcar-request-wb002" ref={formRef}>
        <div className="erp-toolbar"><div className="toolbar-left">
            <button type="button" className="btn-erp light" onClick={goList}>목록</button>
            <button type="button" className="btn-erp light" disabled={busy} onClick={() => addTab('mort-reg-request', '설정등록', '/mortgage/mort-reg-request')}>설정등록</button>
            <button type="button" className="btn-erp light" disabled={!editable} onClick={() => fileRef.current?.click()}>제작증 업로드</button>
            <button type="button" className="btn-erp light" disabled={busy} onClick={showPaper}>등록증 확인</button>
            <button type="button" className="btn-erp light wb002-hidden" disabled={busy} onClick={() => setModal('tax')}>세금계산서/현금영수증 정보</button>
            <input ref={fileRef} type="file" accept={imageUploadEnabled ? "application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png" : "application/pdf,.pdf"} hidden onChange={selectPdf} aria-label={imageUploadEnabled ? '제작증 파일' : '제작증 PDF'} />
        </div><div className="toolbar-right">
            <button type="button" className="btn-erp" disabled={!editable} onClick={() => save('REQUEST')}>신청</button>
            <button type="button" className="btn-erp" disabled={!editable} onClick={() => save()}>저장</button>
            <button type="button" className="btn-erp" disabled={busy} onClick={async () => { if (await gf.confirm('저장하지 않은 내용을 버리고 다시 조회하시겠습니까?')) load(service.SERVICE_ID); }}>새로고침</button>
            <button type="button" className="btn-erp" disabled={!editable || !service.SERVICE_ID} onClick={() => save('DELETE')}>삭제</button>
            <button type="button" className="btn-erp" disabled={busy} onClick={async () => {
                if (!await gf.confirm('작성 중인 내용을 초기화하시겠습니까?')) return;
                loadedKey.current = ':'; navigate(REQUEST_PATH, { replace: true, state: {} }); setTab('owner'); load();
            }}>초기화</button>
            <button type="button" className="btn-erp" disabled={busy} onClick={async () => { if (await gf.confirm('저장하지 않은 내용을 닫으시겠습니까?')) removeTab(activeTabId); }}>닫기</button>
        </div></div>
        {busy && <p className="w-state" role="status">처리 중입니다.</p>}
        {message && <p className="w-message" role="alert">{message}</p>}
            <ErpSection isHeader><div className="erp-row">
                {field('dsService', 'WORK_CD', '신청구분', { span: 2, group: 'SGB', readOnly: true })}
                {field('dsService', 'SERVICE_ID', '접수번호', { readOnly: true })}
                {field('dsCompanyInfo', 'COMPANY_NM', '회사명', { span: 4, readOnly: true })}
                {field('dsService', 'MEMBER_ID', '신청자명', { readOnly: true })}
            </div><div className="erp-row">
                {field('dsService', 'REQUEST_DT', '신청일자', { readOnly: true, type: 'date' })}
                {field('dsService', 'PROC_ST', '신청상태', { span: 2, group: 'PR_ST', readOnly: true })}
                {field('dsService', 'JUDGE_DT', '심사일자', { readOnly: true, type: 'date' })}
                {field('dsService', 'JUDGE_ST', '심사상태', { span: 2, group: 'JG_ST', readOnly: true })}
                {field('dsCarNoDetach', 'NUMPLATE_ST', '배송상태', { span: 2, group: 'NUMST', readOnly: true })}
            </div><div className="erp-row">
                {field('dsService', 'RETURN_TX', '반려사유', { span: 8, readOnly: true })}
                {field('dsService', 'MEMBER_NM', '담당 SC', { span: 2, labelWidth: '80px', readOnly: true })}
                <ErpField label="전시장명" span={2} labelWidth={null} style={{ '--erp-label-width': '80px' }}>
                    <input className="erp-input" aria-label="전시장명" value={selectedBranch?.BRANCH_NM || ''} readOnly />
                </ErpField>
            </div></ErpSection>
            <ErpSection title="자동차정보"><div className="erp-row">
                {field('dsNewCar', 'TASK_CD', '구입조건', { labelWidth: '125px', span: 2, group: 'TASK',
                    options: [{ CODE_ID: 'NORML', CODE_NM: '현금/할부' }, { CODE_ID: 'LEASE', CODE_NM: '리스' }] })}
                <ErpField label="리스구분" span={2} labelWidth={null}>
                    <select className="erp-input" aria-label="리스구분" value={car.TASK_CD === 'LEASE' ? leaseType : ''} disabled={!editable || car.TASK_CD !== 'LEASE'} onChange={event => setLeaseType(event.target.value)}>
                        <option value="">{car.TASK_CD === 'LEASE' ? '선택' : '해당 없음'}</option>
                        {car.TASK_CD === 'LEASE' && <><option value="금융리스">금융리스</option><option value="운용리스">운용리스</option></>}
                    </select>
                </ErpField>
                {field('dsNewCar', 'CARID_NO')}
                {field('dsNewCar', 'REGIST_DATE', '등록예정일자', { span: 3, type: 'date' })}
                {pendingField('전기차 여부', 2)}
            </div><div className="erp-row">
                {field('dsNewCar', 'NUMPLATE_GB', '번호판지정 요구사항', { group: 'NUMGB', span: 5, labelWidth: '125px', options: (codes.NUMGB || []).filter(row => ['F', '7', 'FG', '2', '2G'].includes(row.CODE_ID)),
                    after: <>{control('dsCarNoDetach', 'HOLE_YN', '천공 여부', { group: 'NHOLE' })}{control('dsCarNoDetach', 'SEAL_YN', '봉인 여부', { group: 'NSEAL' })}</> })}
                {field('dsNewCar', 'REQ_CAR_NO', '선택 차량번호', { span: 3, readOnly: true,
                    after: <button type="button" className="btn-erp sm dark" disabled={!editable} onClick={showNumber}>번호선택</button> })}
                <ErpField label="시승차" span={1} labelWidth={null}>
                    <input type="checkbox" aria-label="시승차" checked={false} disabled />
                </ErpField>
                {field('dsNewCar', 'CAR_PACKAGE', '상세모델(KR)', { span: 3, readOnly: true })}
            </div><div className="erp-row">
                {field('dsNewCar', 'CAR_KD', '차 종', { labelWidth:'125px', span: 2, textClass: 'value-black' })}
                {field('dsNewCar', 'CAR_NM', '차 명', { span: 2 })}
                {field('dsNewCar', 'FM_NM', '형 식', { span: 2, textClass: 'value-black' })}
                {field('dsNewCar', 'COLOR_GB', '원동기형식', { span: 2, textClass: 'value-black' })}
                {field('dsNewCar', 'SPMNNO', '형식승인번호', { span: 2, textClass: 'value-black' })}
                {field('dsNewCar', 'BUY_AMT', '공급가액(VAT별도)', { span: 2, labelWidth: '125px', className: 'text-right' })}
            </div></ErpSection>
        <div className="tab-container">
            <div className="tab-header-list" role="tablist" aria-label="신규등록 정보">
                <div className="tab-button-group">
                    <button type="button" role="tab" aria-selected={tab === 'owner'} className={`tab-btn ${tab === 'owner' ? 'active' : ''}`} onClick={() => setTab('owner')}>등록정보</button>
                    <button type="button" role="tab" aria-selected={tab === 'payment'} className={`tab-btn ${tab === 'payment' ? 'active' : ''}`} onClick={() => setTab('payment')}>결제정보</button>
                </div>
            </div>
            <div className="tab-content">
            {tab === 'owner' ? <div role="tabpanel" aria-label="등록정보" className="owner-info-section"><div className="owner-split-layout">
                <ErpSection title="대표 소유자 정보" className="owner-panel owner-main-panel"><div className="erp-row">
                    {field('dsService', 'LINK_ID', '주문(계약서)번호', { span: 4, labelWidth: '125px' })}
                    {field('dsCarNoDetach', 'CUSTOMER_NM', '계약자명', { span: 4 })}
                    {field('dsNewCar', 'OWNER_NM', '대표소유자명', { span: 4 })}
                </div><div className="erp-row">
                    {field('dsNewCar', 'REG_NO', '등록번호', { span: car.REG_GB === 'B' ? 6 : 9, before: control('dsNewCar', 'REG_GB', '등록구분', { group: 'REGGB', inputWidth: '80px' }) })}
                    {car.REG_GB === 'B' && field('dsNewCar', 'BIZ_NO', '사업자번호', { span: 3.5 })}
                    {field('dsNewCar', 'RATIO_NO', '대표소유자 비율(%)', { span: car.REG_GB === 'B' ? 2.5 : 3, labelWidth: '120px', inputWidth: '70px' })}
                </div><div className="erp-row">
                    {field('dsNewCar', 'MPHONE_NO', '휴대폰번호', { span: 6 })}
                    {field('dsNewCar', 'TEL_NO', '전화번호', { span: 6 })}
                </div>{addressFields('dsNewCar', 'OWNER', '소유자주소')}{addressFields('dsNewCar', 'BASE', '사용본거지')}
                </ErpSection>
                <div>{jointPanel('dsOwnerInfo', 0)}
                    {secondOwner && jointPanel('dsOwnerInfo1', 1)}
                </div>
            <ErpSection title="신규등록정보" className="owner-panel fixed-reg-info-section" titleExtra={
                <button type="button" className="btn-erp sm light" disabled={busy} onClick={() => service.SERVICE_ID ? setModal('attach') : setMessage('저장 후 첨부서류를 등록할 수 있습니다.')}>첨부서류</button>
            }><div className="erp-row">
                {field('dsNewCar', 'NTAX_TRGET_CD', '비과세대상', { span: 6, group: 'NTTCD', after: control('dsNewCar', 'NTAX_WHO', '비과세대상자', { group: 'NTWHO', disabled: car.NTAX_TRGET_CD === '00' }) })}
                {field('dsNewCar', 'NTAX_TRGET_GR_CD', '비과세대상등급', { span: 6, group: 'NTTGR', disabled: !gradeTargets.includes(car.NTAX_TRGET_CD),
                    options: (codes.NTTGR || []).filter(row => (EXEMPTION_GRADE_CODES_BY_TARGET[car.NTAX_TRGET_CD] || ['0']).includes(String(row.CODE_ID))),
                    after: <button type="button" className="btn-erp sm light wb002-hidden" disabled={!editable} onClick={showEstimate}>예상금액계산</button> })}
            </div><div className="erp-row">
                {field('dsNewCar', 'BOND_DC', '채권할인여부', { span: 4, group: 'BOND' })}
                {pendingField('채권(공채)할인', 4)}
                {pendingField('국세(면세)', 4)}
                {field('dsNewCar', 'TOTAL_AMT', '등록비용', { span: 4, readOnly: true })}
                    {field('dsNewCar', 'RT_AMT', '환급금액', { span: 4, readOnly: true, className: 'text-right' })}            
            </div><div className="erp-row">
                <ErpField label="취득세카드납부" span={4} labelWidth={null}>
                    <label className="chk-label"><input type="checkbox" aria-label="취득세카드납부" name="CARD_YN" data-record="dsNewCar" checked={car.CARD_YN === 'Y'} disabled={!editable}
                        onChange={event => update('dsNewCar', 'CARD_YN', event.target.checked ? 'Y' : 'N')} />카드납부</label>
                    <label className="chk-label"><input type="checkbox" aria-label="카드납부확인" checked={car.CARD_PAY_YN === 'Y'} disabled />카드납부 확인</label>
                </ErpField>            
                {field('dsNewCar', 'PAY_NM', '카드 결제자명', { span: 4, labelWidth: '110px' })}
                {field('dsNewCar', 'PAY_HP_NO', '결제자 연락처', { span: 4 })}
            </div><div className="erp-row wb002-hidden">
                {field('dsNewCar', 'RETURN_NM', '환급계좌 예금주', { span: 4,
                    before: <input type="checkbox" style={{ margin: '0 5px' }} aria-label="환급예금주를 대표소유자명과 동일하게" disabled={!editable}
                        onChange={event => { if (event.target.checked) update('dsNewCar', 'RETURN_NM', car.OWNER_NM || ''); }} /> })}
                {field('dsNewCar', 'RETURN_NO', '환급계좌', { span: 8, before: control('dsNewCar', 'RT_BANK_CD', '환급은행', { inputWidth: '180px' , group: 'BANK' }) })}
            </div>{addressFields('dsNewCar', 'CARP', '등록증 배송지')}
            <div className="erp-row wb002-hidden"> 
                      {/*추가로 필요한 정보들 넣으면 됨  */}
            </div>
            </ErpSection>            
            <ErpSection title="추가 정보" className="owner-panel fixed-reg-info-section"><div className="erp-row">
                <ErpField label="저공해차여부" span={4} labelWidth={null}><input type="checkbox" aria-label="저공해차여부" checked={car.LOW_POLLUTION_YN === 'Y'} disabled /></ErpField>
                {field('dsNewCar', 'LOW_POLLUTION_KD', '저공해발급 종류', { span: 4, readOnly: true })}
                {field('dsNewCar', 'LOW_POLLUTION_NO', '저공해발급 번호', { span: 4, readOnly: true })}
            </div><div className="erp-row">
                <ErpField label="이메일" span={12} labelWidth={null}>
                    <input className="erp-input" name="CARP_MAIL" data-record="dsNewCar" aria-label="등록증 이메일 아이디" value={(car.CARP_MAIL || '').split('@')[0]} readOnly={!editable}
                        onChange={event => updateEmail(0, event.target.value)} />
                    <span>@</span><input className="erp-input" aria-label="등록증 이메일 도메인" list={domainList} value={(car.CARP_MAIL || '').split('@')[1] || ''} readOnly={!editable}
                        onChange={event => updateEmail(1, event.target.value)} />
                    <datalist id={domainList}>{['naver.com', 'gmail.com', 'daum.net', 'dacos.co.kr'].map(domain => <option key={domain} value={domain} />)}</datalist>
                    <button type="button" className="btn-erp light" disabled={!editable} onClick={() => update('dsNewCar', 'CARP_MAIL', '')}>지우기</button>
                </ErpField>
            </div>
            <div className="erp-row">
                <ErpField label="메모" span={12} labelWidth={null}>
                    <textarea className="erp-input erp-textArea" aria-label="메모" name="MEMO_TX" data-record="dsNewCar" maxLength={2000} value={car.MEMO_TX || ''} readOnly={!editable} onChange={event => update('dsNewCar', 'MEMO_TX', event.target.value)} />
                </ErpField>
            </div>
            </ErpSection>
        </div>
    </div>
                : <div role="tabpanel" aria-label="결제정보" className="payment-info-section"><ErpSection title="결제 및 납부 정보" titleExtra={<>
                        <button type="button" className="btn-erp sm light" disabled={!service.SERVICE_ID || car.BOND_LINK_YN !== 'Y' || busy} onClick={() => setModal('bond')}>채권 인쇄</button>
                        <button type="button" className="btn-erp sm light" disabled={!service.SERVICE_ID || busy} onClick={() => setModal('receipt')}>납부영수증</button>
                    </>}><div className="erp-row wb002-hidden">
                    {field('dsNewCar', 'PAY_NM', '결제자명', { span: 4 })}{field('dsNewCar', 'PAY_HP_NO', '결제자 연락처', { span: 4 })}
                    {field('dsNewCar', 'PAY_ST', '납부상태', { span: 4, group: 'PAYST', readOnly: true })}
                </div><div className="erp-row wb002-hidden">
                    {field('dsNewCar', 'PAY_ME', '납부방법', { span: 4, group: 'PAYME', readOnly: true })}
                    {field('dsNewCar', 'VBANK_NO', '가상계좌', { span: 4, readOnly: true, before: control('dsNewCar', 'VBANK_CD', '가상계좌 은행', { group: 'BANK', readOnly: true }) })}
                </div><div className="erp-row wb002-payment-summary">
                    <ErpField label="입금구분" span={4} labelWidth={null}>
                        <input className="erp-input" aria-label="입금구분" value="후납" readOnly />
                    </ErpField>
                    <div className="erp-spacer" style={{ flex: 4 }} />
                    {field('dsNewCar', 'TOTAL_AMT', '총금액', { span: 4, readOnly: true, className: 'text-right', after: <span className="wonText">원</span> })}
                </div><div className="erp-row mt-10"><div className="ag-theme-alpine" style={{ width: '100%', height: '286px' }}>
                    <AgGridReact theme="legacy" suppressMovableColumns suppressDragLeaveHidesColumns suppressColumnMoveAnimation suppressClickEdit
                        rowData={data.dsPaymentList.filter(row => !['UNUM', 'UREG'].includes(row.PAY_KD))} columnDefs={paymentColumns}
                        defaultColDef={{ sortable: true, resizable: true, suppressMovable: true, cellClass: 'ag-center-cell', editable: false }} />
                </div></div></ErpSection></div>}
        </div></div>
        {modal === 'pdf' && preview && <div className="w-modal-backdrop"><section className="w-modal w-certificate-modal" role="dialog" aria-modal="true" aria-labelledby="w-pdf-title" aria-describedby="w-pdf-description">
            <header className="w-certificate-header"><div><span className="w-certificate-eyebrow">제작증 업로드</span>
                <h3 id="w-pdf-title">제작증 반영 내용 확인</h3></div><span className="w-certificate-file" title={preview.file.name}>{preview.file.name}</span>
                <p id="w-pdf-description">변경될 값을 확인해 주세요. 실제 저장은 저장·신청 버튼을 누를 때 진행됩니다.</p>
            </header>
            <div className="w-certificate-body">{[
                { title: '차량 정보', record: 'dsNewCar', names: certificateVehicleFields, className: 'w-certificate-vehicle' },
                { title: '대표 소유자', record: 'dsNewCar', names: certificateOwnerFields },
                ...['dsOwnerInfo', 'dsOwnerInfo1'].map((record, index) => ({ title: `공동 소유자${index ? ' 2' : ''}`, record, names: certificateJointFields })),
                { title: '차량제원 · 추가정보', record: 'dsNewCar', names: Object.keys(preview.values.dsNewCar || {}).filter(name =>
                    !certificateVehicleFields.includes(name) && !certificateOwnerFields.includes(name)), details: true }
            ].map(group => {
                const names = group.names.filter(name => Object.prototype.hasOwnProperty.call(preview.values[group.record] || {}, name));
                if (!names.length) return null;
                const fields = <dl className="w-certificate-fields">{names.map(name => {
                    const value = preview.values[group.record][name];
                    const previous = data[group.record][name];
                    const changed = String(previous ?? '') !== String(value ?? '');
                    const hasPrevious = previous !== '' && previous !== undefined && previous !== null;
                    return <div key={name} className={`w-certificate-field ${changed ? 'is-changed' : ''} ${['CAR_NM', 'ADDRESS', 'DEBTOR_ADDR'].includes(name) ? 'is-wide' : ''}`}>
                        <dt>{certificateLabels[name] || fieldLabels[name] || name}</dt><dd>
                            <span className={`w-certificate-value ${name === 'CARID_NO' ? 'is-vin' : ''}`}>{previewValue(name, value, codes)}</span>
                            {changed && hasPrevious && <span className="w-certificate-previous">기존 {previewValue(name, previous, codes)}</span>}
                        </dd></div>;
                })}</dl>;
                return group.details ? <details key={group.title} className="w-certificate-specs"><summary>{group.title}<span>{names.length}개 항목</span></summary>{fields}</details>
                    : <section key={group.title} className={`w-certificate-card ${group.className || ''}`} aria-label={group.title}><h4>{group.title}</h4>{fields}</section>;
            })}</div>
            <footer className="w-bottom-actions w-certificate-footer"><span>파란 항목이 화면에 새로 반영됩니다.</span><button type="button" className="btn-erp" onClick={async () => {
                setData(previous => ({ ...previous, ...Object.fromEntries(Object.entries(preview.values)
                    .map(([record, fields]) => [record, { ...previous[record], ...fields }])) }));
                if (preview.values.dsOwnerInfo1) setSecondOwner(true);
                setCertificate(preview.file); setPreview(null); setModal('');
                setConfirmedEstimate(null);
                setMessage(`제작증을 화면에 반영했습니다. 저장·신청 시 입력정보만 저장되며 원본 PDF는 보관하지 않습니다.${preview.values.dsOwnerInfo ? ' 대표·공동소유자 비율은 직접 입력해 주세요.' : ''}`);
                if (preview.values.dsOwnerInfo) {
                    setTab('owner');
                    await gf.alert('대표소유자 비율을 입력해 주세요.');
                    focusError({ key: 'dsNewCar', name: 'RATIO_NO', message: '대표소유자 비율을 입력해 주세요.' });
                }
            }}>반영</button><button type="button" className="btn-erp light" onClick={() => { setPreview(null); setModal(''); }}>취소</button></footer>
        </section></div>}
        {modal === 'estimate' && estimatePreview && <div className="w-modal-backdrop"><section className="w-modal" role="dialog" aria-modal="true" aria-labelledby="w-estimate-title">
            <h3 id="w-estimate-title">예상금액 확인</h3><p>확인하면 화면에 반영되며, 저장·신청 시 결제정보에 저장됩니다.</p>
            <p>사용본거지: {estimatePreview.car.BASE_ADDRESS} / 차량: {estimatePreview.car.CAR_NM}{estimatePreview.car.VH_TY_CD === '3' ? ' (다목적)' : ''}</p>
            <p>취득세 감면: {formatAmount(estimatePreview.acqReductionAmt)}원 / {estimatePreview.exemptionReason || '감면 없음'}</p>
            <p>공채: {estimatePreview.bondReliefReason} / 매입기준금액 {formatAmount(estimatePreview.bondBaseAmt)}원</p>
            <table className="w-payments"><thead><tr><th>항목</th><th>예상금액</th></tr></thead><tbody>
                {estimatePreview.updatedPaymentList.map(row => <tr key={row.PAY_KD}><th>{payLabels[row.PAY_KD] || row.PAY_KD}</th><td>{formatAmount(row.PAY_AMT)}원</td></tr>)}
            </tbody><tfoot><tr><th>총 입금액{estimatePreview.isCardPay ? ' (취득세 카드납부 제외)' : ''}</th><td>{formatAmount(estimatePreview.totalAmt)}원</td></tr></tfoot></table>
            <div className="w-bottom-actions"><button type="button" className="btn-erp" onClick={() => {
                setData(previous => ({ ...previous, dsNewCar: { ...previous.dsNewCar, ...estimatePreview.car,
                    TOTAL_AMT: estimatePreview.totalAmt, PREREG_AMT: estimatePreview.totalAmt, BOND_AMT: estimatePreview.bond,
                    STANDARD_AMT: estimatePreview.taxableStandard, NTAX_APPLC_CD: estimatePreview.ntaxApplyCode }, dsPaymentList: estimatePreview.updatedPaymentList }));
                setConfirmedEstimate(estimatePreview); setEstimatePreview(null); setModal(''); setMessage('예상금액을 화면에 반영했습니다. 저장·신청 시 결제정보에 저장됩니다.');
            }}>확인</button><button type="button" className="btn-erp light" onClick={() => { setEstimatePreview(null); setModal(''); }}>취소</button></div>
        </section></div>}
        {modal === 'tax' && <div className="w-modal-backdrop"><section className="w-modal w-certificate-modal w-tax-modal" role="dialog" aria-modal="true" aria-labelledby="w-tax-title" aria-describedby="w-tax-description">
            <header className="w-certificate-header">
                <div><span className="w-certificate-eyebrow">증빙 정보</span><h3 id="w-tax-title">세금계산서/현금영수증 정보</h3></div>
                <p id="w-tax-description">입력한 정보는 신청 화면에서 저장·신청할 때 함께 저장됩니다.</p>
            </header>
            <div className="w-certificate-body">
                <section className="w-certificate-card w-tax-wide">
                    <h4>증빙 종류</h4>
                    <div className="w-tax-kind">{control('dsTaxReceipt', 'GUBUN', '증빙 종류', { group: 'RECEIPT', options: [{ CODE_ID: 'TAX', CODE_NM: '세금계산서' }, { CODE_ID: 'CASH', CODE_NM: '현금영수증' }] })}</div>
                    {!tax.GUBUN && <p className="w-tax-hint">증빙 종류를 선택하면 입력 항목이 표시됩니다.</p>}
                </section>
                {tax.GUBUN === 'CASH' && <section className="w-certificate-card w-tax-wide">
                    <h4>현금영수증 발급 정보</h4>
                    <div className="w-tax-fields">
                        <label className="w-tax-field"><span>휴대폰번호</span>{control('dsTaxReceipt', 'PHONE_NO', '현금영수증 휴대폰번호')}</label>
                        <label className="w-tax-field"><span>사업자번호</span>{control('dsTaxReceipt', 'REG_NO', '현금영수증 사업자번호')}</label>
                    </div>
                    <p className="w-tax-hint">휴대폰번호 또는 사업자번호 중 하나를 입력해 주세요.</p>
                </section>}
                {tax.GUBUN === 'TAX' && <>
                    <section className="w-certificate-card">
                        <h4>사업자 정보</h4>
                        <div className="w-tax-fields">
                            <label className="w-tax-field"><span>사업자번호</span>{control('dsTaxReceipt', 'REG_NO', '세금계산서 사업자번호')}</label>
                            <label className="w-tax-field"><span>상호명</span>{control('dsTaxReceipt', 'COMPANY_NM', '상호명')}</label>
                            <label className="w-tax-field w-tax-wide"><span>대표자명</span>{control('dsTaxReceipt', 'NAME', '대표자명')}</label>
                            <label className="w-tax-field"><span>업태</span>{control('dsTaxReceipt', 'BUSINESS_TYPE', '업태')}</label>
                            <label className="w-tax-field"><span>업종</span>{control('dsTaxReceipt', 'INDUSTRY_TYPE', '업종')}</label>
                        </div>
                    </section>
                    <section className="w-certificate-card">
                        <h4>연락처 · 이메일</h4>
                        <div className="w-tax-fields">
                            <label className="w-tax-field w-tax-wide"><span>연락처</span>{control('dsTaxReceipt', 'PHONE_NO', '연락처')}</label>
                            <label className="w-tax-field w-tax-wide"><span>세금계산서 이메일</span>{control('dsTaxReceipt', 'MAIL1', '세금계산서 이메일')}</label>
                            <label className="w-tax-field w-tax-wide"><span>추가 이메일</span>{control('dsTaxReceipt', 'MAIL2', '추가 이메일')}</label>
                        </div>
                    </section>
                    <section className="w-certificate-card w-tax-wide">
                        <h4>사업장 주소</h4>
                        <div className="w-tax-address">
                            <label className="w-tax-field"><span>주소</span>{control('dsTaxReceipt', 'ADDR', '사업장주소', { readOnly: true })}</label>
                            <button type="button" className="btn-erp light" disabled={!editable} onClick={() => setAddressTarget({ key: 'dsTaxReceipt', prefix: 'TAX' })}>주소 검색</button>
                        </div>
                        <label className="w-tax-field w-tax-detail"><span>상세주소</span>{control('dsTaxReceipt', 'ADDR_DT', '사업장주소 상세')}</label>
                    </section>
                </>}
            </div>
            <footer className="w-bottom-actions w-certificate-footer">
                <span>닫은 후에도 입력한 내용은 화면에 유지됩니다.</span>
                <button type="button" className="btn-erp" onClick={() => setModal('')}>닫기</button>
            </footer>
        </section></div>}
        {modal === 'attach' && <WaNewcarAttachModal open dsService={service} dsNewCar={car} dsOwnerInfo={data.dsOwnerInfo} dsCarNoDetach={detach}
            readOnly={!canEditW(service)} allowSms={false}
            dsUserInfo={data.dsUserInfo} setDsCarNoDetach={updater => setData(previous => ({ ...previous, dsCarNoDetach: typeof updater === 'function' ? updater(previous.dsCarNoDetach) : updater }))}
            saveProcess={() => save()} onClose={() => setModal('')} />}
        {modal === 'number' && <NumberPlateModal isOpen dsService={service} dsNewCar={car} dsCarNoDetach={detach} dsUserInfo={data.dsUserInfo}
            carIdNo={car.CARID_NO} taskCd={car.TASK_CD} onClose={() => setModal('')} onSelect={async (success, number) => {
                if (success) {
                    const next = { ...data, dsNewCar: { ...car, REQ_CAR_NO: number } };
                    setData(next); await save('SAVE', next);
                }
                setModal('');
            }} />}
        {modal === 'receipt' && <NewCarReceiptModal dsService={service} dsNewCar={car} dsPaymentList={data.dsPaymentList} dsCompanyInfo={data.dsCompanyInfo} gf={gf} onClose={() => setModal('')} />}
        {modal === 'bond' && <BondReceiptModal dsService={service} dsNewCar={car} dsPaymentList={data.dsPaymentList} dsCompanyInfo={data.dsCompanyInfo} gf={gf} onClose={() => setModal('')} />}
        {modal === 'paper' && <div className="w-modal-backdrop"><section className="w-modal" role="dialog" aria-modal="true" aria-labelledby="w-paper-title">
            <h3 id="w-paper-title">등록증 확인</h3><iframe className="w-paper" title="자동차 등록증 PDF" src={paperUrl} />
            <button type="button" className="btn-erp light" onClick={() => { setModal(''); setPaperUrl(''); }}>닫기</button>
        </section></div>}
        <AddressSearchModal isOpen={Boolean(addressTarget)} onClose={() => setAddressTarget(null)} onSelect={selectAddress} />
    </div>;
};

export default NewcarRequest_WB002;

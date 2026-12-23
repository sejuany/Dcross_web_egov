import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { gf } from '../../utils/utils';
import { useAuth } from '../../context/AuthContext';
import { useTabs } from '../../context/TabContext';
import ErpSection from '../common/ErpSection';
import ErpField from '../common/ErpField';
import { MortErsReceiptViewer } from '../mortgageerase/MortErsList';
import '../mortgageerase/MortErsList.css';
import './CeMortErsRequest.css';

const ROUTE = '/constructequip/ce-mort-ers-request';
const LIST_ROUTE = '/constructequip/ce-mort-ers-list';
const emptyService = { SERVICE_ID: '', WORK_CD: '041', PROC_ST: 'INPUT', JUDGE_ST: '', REQUEST_DT: '', JUDGE_DT: '', RETURN_TX: '', GOVT_ID: '' };
const emptyMortgage = { CAR_NO: '', MORT_NM: '', REG_GB: '', REG_NO: '', BIZ_NO: '', BOND_AMT: 0, PAY_NM: '', PAY_HP_NO: '', PAY_GB: 'A', PAY_ME: 'B', PAY_ST: 'N', VBANK_CD: '', VBANK_NO: '', TOTAL_AMT: 0, PAY_TP: 'GUN' };
const emptyCarInfo = { EULBU_NO: '', CARID_NO: '', CAR_NM: '', CAR_KD: '', CAR_US: '', CAR_YY: '', CARREG_DT: '', MORTREG_DT: '', MORT_CT: '', DIST_CT: '', REGIST_DETAIL_CD: '' };

const userValue = (user, ...keys) => {
    for (const key of keys) if (user?.[key] !== undefined && user?.[key] !== null) return String(user[key]);
    return '';
};
const normalizeCeCarNo = value => String(value || '').replace(/\s/g, '').toUpperCase().slice(0, 16);
const getCeCarNoError = value => {
    const normalized = normalizeCeCarNo(value);
    if (normalized.length < 7 || normalized.length > 16 || !/^[0-9A-Z가-힣-]+$/.test(normalized)) {
        return '건설기계 등록번호를 7~16자리로 입력해 주세요.';
    }
    return '';
};
const formatNumberMask = (value, groups) => {
    const raw = String(value || '').replace(/[-\s]/g, '');
    let offset = 0;
    return groups.map(size => {
        const part = raw.slice(offset, offset + size);
        offset += size;
        return part;
    }).filter(Boolean).join('-');
};
const formatEulbuNo = value => formatNumberMask(value, [4, 8, 6]);
const formatElectronicNo = value => formatNumberMask(value, [5, 1, 4, 9]);

const normalizePhone = value => String(value || '').replace(/\D/g, '').slice(0, 11);
const formatPhone = value => {
    const digits = normalizePhone(value);
    if (digits.length <= 3) return digits;
    const middle = digits.startsWith('010') || digits.length === 11 ? 4 : 3;
    if (digits.length <= 3 + middle) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
    return `${digits.slice(0, 3)}-${digits.slice(3, 3 + middle)}-${digits.slice(3 + middle)}`;
};
const validPhone = value => !value || /^(?:010\d{8}|01[16789]\d{7,8})$/.test(normalizePhone(value));
const amountValue = value => Number(String(value ?? '').replace(/\D/g, '')) || 0;
const formatAmount = value => Number(value || 0).toLocaleString('ko-KR');
const formatDate = value => {
    const text = String(value || '');
    const digits = text.replace(/\D/g, '');
    return digits.length === 8 ? `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}` : text;
};
const taxAmount = (kind, bondAmount, tax) => {
    const minimum = Number(tax?.[`${kind}_AMT`] || 0);
    const raw = String(tax?.[`${kind}_BASE`] || '').toUpperCase() === `${kind}_PER`
        ? Math.max(Number(bondAmount || 0) * Number(tax?.[`${kind}_PER`] || 0), minimum)
        : minimum;
    return Math.floor(raw / 10) * 10;
};
const ceRegistrationTax = carNo => {
    const text = normalizeCeCarNo(carNo);
    const type = text.startsWith('0') ? text.slice(1, 3) : text.slice(2, 4);
    return ['06', '14'].includes(type) ? 10000 : 12000;
};

function CeMortErsRequest() {
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useAuth();
    const { activeTabId, removeTab } = useTabs();
    const toastTimer = useRef(null);
    const validationPopupOpen = useRef(false);
    const loadVersion = useRef(0);
    const handledReceipt = useRef(null);
    const receiptNo = location.state?.receiptNo || '';
    const memberGb = userValue(user, 'member_GB', 'MEMBER_GB').toUpperCase();
    const isGovt = memberGb === 'GU';
    const isDacos = memberGb.startsWith('U');

    const [service, setService] = useState(emptyService);
    const [mortgage, setMortgage] = useState(emptyMortgage);
    const [carInfo, setCarInfo] = useState(emptyCarInfo);
    const [payments, setPayments] = useState([]);
    const [company, setCompany] = useState({});
    const [workCp, setWorkCp] = useState({});
    const [tax, setTax] = useState({});
    const [codes, setCodes] = useState({});
    const [loading, setLoading] = useState(false);
    const [toast, setToast] = useState('');
    const [receiptOpen, setReceiptOpen] = useState(false);
    const [smsInfo, setSmsInfo] = useState({});
    const [electronicNo, setElectronicNo] = useState('');
    const [modifyOpen, setModifyOpen] = useState(false);
    const [modifyTab, setModifyTab] = useState('1');
    const [modifyValue, setModifyValue] = useState('');

    const notify = useCallback(message => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast(message);
        toastTimer.current = setTimeout(() => setToast(''), 3000);
    }, []);
    useEffect(() => () => toastTimer.current && clearTimeout(toastTimer.current), []);

    const codeName = useCallback((group, value) =>
        codes[group]?.find(code => code.CODE_ID === value)?.CODE_NM || value || '', [codes]);
    const editable = !service.SERVICE_ID || ['INPUT', 'SAV', 'C_REQ'].includes(service.PROC_ST || 'INPUT');
    const formEditable = !isGovt && editable;
    const feeMonthEditable = formEditable && memberGb !== 'SU';
    const judgeEditable = isGovt && !!service.SERVICE_ID
        && ['S_REQ', 'J_REQ', 'RET'].includes(service.JUDGE_ST || '');

    const totalAmount = useMemo(() => payments.reduce((sum, row) => {
        if (mortgage.PAY_TP === 'MON' && row.PAY_KD === 'FEE') return sum;
        return sum + Number(row.PAY_AMT || 0);
    }, 0), [mortgage.PAY_TP, payments]);
    useEffect(() => setMortgage(previous => ({ ...previous, TOTAL_AMT: totalAmount })), [totalAmount]);

    const recalculatePayments = useCallback((carNo, bondAmount, cp, taxInfo, previous = []) => {
        const byKind = Object.fromEntries(previous.map(row => [row.PAY_KD, row]));
        return [
            { ...(byKind.FEE || {}), PAY_KD: 'FEE', PAY_AMT: Number(cp?.FEE || 0), PAY_OP: cp?.PAYMENT_OP || '', PAY_ST: byKind.FEE?.PAY_ST || 'N' },
            { ...(byKind.REGIS || {}), PAY_KD: 'REGIS', PAY_AMT: ceRegistrationTax(carNo), PAY_OP: 'Y', PAY_ST: byKind.REGIS?.PAY_ST || 'N' },
            { ...(byKind.STAMP || {}), PAY_KD: 'STAMP', PAY_AMT: taxAmount('STAMP', bondAmount, taxInfo), PAY_OP: 'Y', PAY_ST: byKind.STAMP?.PAY_ST || 'N' }
        ];
    }, []);

    const loadCodes = useCallback(async () => {
        const groups = ['SGB', 'PR_ST', 'JG_ST', 'PAYME', 'PAYST', 'PAYKD', 'BANK', 'CARUS', 'GOVT'];
        try {
            const responses = await Promise.all(groups.map(group => axios.get(`/api/codes/${group}`)));
            setCodes(Object.fromEntries(groups.map((group, index) => [group, responses[index].data?.codes || []])));
        } catch { notify('공통 코드를 불러오지 못했습니다.'); }
    }, [notify]);

    const applyDetail = useCallback(data => {
        const nextService = { ...emptyService, ...(data.service || {}) };
        const nextMortgage = { ...emptyMortgage, ...(data.mortgage || {}), PAY_HP_NO: formatPhone(data.mortgage?.PAY_HP_NO) };
        const nextCarInfo = { ...emptyCarInfo, ...(data.carInfo || {}) };
        setService(nextService);
        setMortgage(nextMortgage);
        setCarInfo(nextCarInfo);
        setPayments(Array.isArray(data.payments) ? data.payments : []);
        setCompany(data.company || {});
        setWorkCp(data.workCp || {});
        setTax(data.tax || {});
        setSmsInfo(data.smsInfo || {});
        setElectronicNo(data.payments?.find(row => row.PAY_KD === 'REGIS')?.VBANK_NO || '');
    }, []);

    const loadDetail = useCallback(async serviceId => {
        if (!serviceId) return;
        const version = ++loadVersion.current;
        setLoading(true);
        try {
            const response = await axios.get(`/api/constructequip/ers/detail/${encodeURIComponent(serviceId)}`);
            if (version === loadVersion.current) applyDetail(response.data?.data || {});
        } catch (error) {
            if (version === loadVersion.current) notify(error.response?.data?.message || '신청 정보를 불러오지 못했습니다.');
        } finally { if (version === loadVersion.current) setLoading(false); }
    }, [applyDetail, notify]);

    const initRequest = useCallback(async () => {
        const version = ++loadVersion.current;
        handledReceipt.current = '';
        navigate(location.pathname, { replace: true, state: {} });
        setLoading(true);
        try {
            const response = await axios.get('/api/constructequip/ers/request/init');
            if (version !== loadVersion.current) return;
            const data = response.data?.data || {};
            const cp = data.workCp || {};
            const taxInfo = data.tax || {};
            setService({ ...emptyService, ...(data.service || {}) });
            setMortgage({
                ...emptyMortgage,
                MORT_NM: data.company?.COMPANY_NM || '',
                BIZ_NO: data.company?.BIZ_NO || '',
                PAY_GB: cp.PAYMENT_GB || 'A',
                PAY_ME: cp.PAYMENT_ME || 'B',
                PAY_TP: cp.PAYMENT_TP || 'GUN'
            });
            setCarInfo(emptyCarInfo);
            setCompany(data.company || {});
            setWorkCp(cp);
            setTax(taxInfo);
            setPayments(recalculatePayments('', 0, cp, taxInfo));
            setSmsInfo({});
            setElectronicNo('');
            setReceiptOpen(false);
        } catch (error) {
            if (version === loadVersion.current) notify(error.response?.data?.message || '신규 신청 기본정보를 불러오지 못했습니다.');
        } finally { if (version === loadVersion.current) setLoading(false); }
    }, [location.pathname, navigate, notify, recalculatePayments]);

    useEffect(() => { loadCodes(); }, [loadCodes]);
    useEffect(() => {
        if (!user || location.pathname !== ROUTE || handledReceipt.current === receiptNo) return;
        handledReceipt.current = receiptNo;
        if (receiptNo) loadDetail(receiptNo); else initRequest();
    }, [initRequest, loadDetail, location.pathname, receiptNo, user]);

    const updateMortgage = (key, value) => setMortgage(previous => ({ ...previous, [key]: value }));
    const changeCarNo = value => {
        const carNo = normalizeCeCarNo(value);
        setMortgage(previous => ({ ...previous, CAR_NO: carNo, BOND_AMT: 0 }));
        setCarInfo(emptyCarInfo);
        setPayments(previous => recalculatePayments(carNo, 0, workCp, tax, previous));
    };
    const changeBond = value => {
        const bond = amountValue(value);
        updateMortgage('BOND_AMT', bond);
        setPayments(previous => recalculatePayments(mortgage.CAR_NO, bond, workCp, tax, previous));
    };


    const showValidation = async message => {
        if (validationPopupOpen.current) return;
        validationPopupOpen.current = true;
        try { await gf.alert(message); }
        finally { validationPopupOpen.current = false; }
    };

    const processRequest = async requestedStatus => {
        if (validationPopupOpen.current || loading) return;
        if (isGovt) {
            setLoading(true);
            try {
                const response = await axios.post('/api/constructequip/ers/request/process', {
                    service: { ...service, PROC_ST: service.JUDGE_ST }, EPAY_NO: electronicNo
                });
                applyDetail(response.data?.data || {});
                notify(service.JUDGE_ST === 'RET' ? '반려 처리했습니다.' : '심사 정보를 저장했습니다.');
            } catch (error) { notify(error.response?.data?.message || '심사 저장에 실패했습니다.'); }
            finally { setLoading(false); }
            return;
        }

        const applying = requestedStatus === 'W_REQ';
        if (memberGb === 'CU' && userValue(user, 'company_ID', 'COMPANY_ID').toUpperCase() === 'CB033' && applying) {
            notify('해당 계정은 건설기계 말소를 신청할 수 없습니다.'); return;
        }
        const carNoError = getCeCarNoError(mortgage.CAR_NO);
        if (carNoError) { await showValidation(carNoError); return; }
        if (Number(mortgage.BOND_AMT || 0) < 100000) { await showValidation('채권가액은 6자리 이상 입력해 주세요.'); return; }
        if (String(mortgage.PAY_NM || '').trim().length > 50) { await showValidation('결제자명은 50자 이내로 입력해 주세요.'); return; }
        if (!validPhone(mortgage.PAY_HP_NO)) { await showValidation('휴대폰번호 형식을 확인해 주세요.'); return; }
        if (applying && !mortgage.PAY_HP_NO && !window.confirm('결제자의 휴대폰번호가 입력되지 않았습니다.\n휴대폰번호 없이 계속하시겠습니까?')) return;

        let allowDuplicate = false;
        if (applying) {
            try {
                const duplicateResponse = await axios.post('/api/constructequip/ers/request/duplicate', {
                    SERVICE_ID: service.SERVICE_ID, CAR_NO: mortgage.CAR_NO, EULBU_NO: carInfo.EULBU_NO
                });
                const duplicates = duplicateResponse.data?.list || [];
                if (duplicates.length) {
                    const ids = duplicates.map(row => row.SERVICE_ID).join(', ');
                    allowDuplicate = window.confirm(`동일한 차량번호와 을부번호의 데이터가 있습니다.\n중복 입금되지 않도록 안내해야 합니다.\n중복 신청번호: ${ids}\n계속하시겠습니까?`);
                    if (!allowDuplicate) return;
                }
            } catch (error) { notify(error.response?.data?.message || '중복 신청 확인에 실패했습니다.'); return; }
            if (!window.confirm('건설기계 저당말소를 신청하시겠습니까?')) return;
        }

        setLoading(true);
        try {
            const response = await axios.post('/api/constructequip/ers/request/process', {
                service: { ...service, PROC_ST: requestedStatus },
                mortgage: { ...mortgage, CAR_NO: normalizeCeCarNo(mortgage.CAR_NO), PAY_HP_NO: formatPhone(mortgage.PAY_HP_NO) },
                carInfo, payments, allowDuplicate
            });
            applyDetail(response.data?.data || {});
            notify(applying ? '건설기계 저당말소를 신청했습니다.' : '저장했습니다.');
        } catch (error) { notify(error.response?.data?.message || '저장 처리에 실패했습니다.'); }
        finally { setLoading(false); }
    };

    const deleteRequest = async () => {
        if (!service.SERVICE_ID) { notify('저장되지 않은 신청입니다.'); return; }
        if (!window.confirm('이 신청을 삭제하시겠습니까?')) return;
        try {
            await axios.post('/api/constructequip/ers/request/delete', { SERVICE_ID: service.SERVICE_ID });
            notify('삭제했습니다.');
            setTimeout(() => navigate(LIST_ROUTE), 500);
        } catch (error) { notify(error.response?.data?.message || '삭제하지 못했습니다.'); }
    };

    const sendSms = async () => {
        const phone = normalizePhone(mortgage.PAY_HP_NO);
        if (!service.SERVICE_ID || !mortgage.VBANK_NO) { notify('가상계좌가 발급된 저장 건에서만 문자를 보낼 수 있습니다.'); return; }
        if (phone.length !== 11) { await showValidation('휴대폰번호를 정확히 입력해 주세요.'); return; }
        const companyName = String(company.COMPANY_NM || '').replace('_건기', '');
        const text = `${companyName} ${mortgage.CAR_NO} 저당말소 ${formatAmount(mortgage.TOTAL_AMT)}원 우리은행 [${mortgage.VBANK_NO}] 입금요청, 7일유효`;
        try {
            await axios.post('/api/constructequip/ers/request/sms', { SERVICE_ID: service.SERVICE_ID, PAY_HP_NO: phone, TEXT: text });
            notify('가상계좌 안내 문자를 발송했습니다.');
            loadDetail(service.SERVICE_ID);
        } catch (error) { notify(error.response?.data?.message || '문자 발송에 실패했습니다.'); }
    };

    const saveModifiedInfo = async () => {
        if (!modifyValue.trim()) { await showValidation('변경할 값을 입력해 주세요.'); return; }
        const target = modifyTab === '1'
            ? { TABLE: 'TR_CE_INFO', FIELD: 'READ_YN' }
            : { TABLE: 'TR_CE_INFO_DT', FIELD: 'REG_GB' };
        if (!window.confirm(`${modifyTab === '1' ? '처리상태' : '등록번호'}를 '${modifyValue.trim()}'(으)로 변경하시겠습니까?`)) return;
        try {
            await axios.post('/api/constructequip/ers/request/update-info', {
                SERVICE_ID: service.SERVICE_ID, ...target, VALUE: modifyValue.trim(), EULBU_NO: carInfo.EULBU_NO
            });
            setModifyOpen(false); setModifyValue(''); notify('변경이 완료되었습니다.'); loadDetail(service.SERVICE_ID);
        } catch (error) { notify(error.response?.data?.message || '정보 변경에 실패했습니다.'); }
    };

    const close = useCallback(() => {
        if (activeTabId) removeTab(activeTabId); else navigate(LIST_ROUTE);
    }, [activeTabId, navigate, removeTab]);
    useEffect(() => {
        const handler = event => {
            if (location.pathname !== ROUTE || validationPopupOpen.current) return;
            if (event.key === 'F3' && formEditable) { event.preventDefault(); processRequest('W_REQ'); }
            else if (event.key === 'F4' && (formEditable || judgeEditable)) { event.preventDefault(); processRequest('SAV'); }
            else if (event.key === 'F5' && service.SERVICE_ID) { event.preventDefault(); loadDetail(service.SERVICE_ID); }
            else if (event.key === 'F6') { event.preventDefault(); deleteRequest(); }
            else if (event.key === 'F8' && !isGovt) { event.preventDefault(); initRequest(); }
            else if (event.key === 'F9') { event.preventDefault(); close(); }
            else if (event.key === 'F10') { event.preventDefault(); navigate(LIST_ROUTE); }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    });

    const receiptRows = [{ ...service, ...mortgage,
        BANK_NM: codeName('BANK', mortgage.VBANK_CD), PAY_ME: codeName('PAYME', mortgage.PAY_ME), GOVT_NM: codeName('GOVT', service.GOVT_ID),
        FEE_AMT: payments.find(row => row.PAY_KD === 'FEE')?.PAY_AMT, REGIS_AMT: payments.find(row => row.PAY_KD === 'REGIS')?.PAY_AMT,
        REGIS_NO: payments.find(row => row.PAY_KD === 'REGIS')?.VBANK_NO, STAMP_AMT: payments.find(row => row.PAY_KD === 'STAMP')?.PAY_AMT,
        PAY_DT: mortgage.PAY_DT || payments.find(row => row.PAY_DT)?.PAY_DT }];

    return <div className="mort-ers-request mort-request-form">
        {toast && <div className="toast-notification">{toast}</div>}
        <div className="status-toolbar"><div className="toolbar-left"><button className="btn-status" onClick={() => navigate(LIST_ROUTE)}>목록[F10]</button><span className="toolbar-title">저당말소 신청</span></div><div className="toolbar-right">
            {isDacos && <button className="btn-status" onClick={() => setModifyOpen(true)} disabled={!service.SERVICE_ID}>정보수정</button>}
            <button className="btn-status" onClick={() => processRequest('W_REQ')} disabled={!formEditable || loading}>{memberGb === 'SU' ? '요청[F3]' : '신청[F3]'}</button>
            <button className="btn-status" onClick={() => processRequest('SAV')} disabled={(!formEditable && !judgeEditable) || loading}>저장[F4]</button>
            <button className="btn-status" onClick={() => loadDetail(service.SERVICE_ID)} disabled={!service.SERVICE_ID}>새로고침[F5]</button>
            <button className="btn-status" onClick={deleteRequest} disabled={!service.SERVICE_ID || isGovt}>삭제[F6]</button>
            <button className="btn-status" onClick={initRequest} disabled={isGovt}>초기화[F8]</button>
            <button className="btn-status" onClick={close}>닫기[F9]</button>
        </div></div>

        <ErpSection isHeader><div className="erp-row">
            <ErpField label="신청구분" span={2}><input className="erp-input" value={codeName('SGB', '041') || '건설기계 저당말소'} readOnly /></ErpField>
            <ErpField label="접수번호" span={2}><input className="erp-input" value={service.SERVICE_ID || ''} readOnly /></ErpField>
            <ErpField label="신청자명" span={2}><input className="erp-input" value={service.MEMBER_NM || userValue(user, 'member_NM', 'MEMBER_NM')} readOnly /></ErpField>
        </div><div className="erp-row">
            <ErpField label="신청일자" span={2}><input className="erp-input" value={formatDate(service.REQUEST_DT)} readOnly /></ErpField>
            <ErpField label="신청상태" span={2}><input className="erp-input" value={codeName('PR_ST', service.PROC_ST)} readOnly /></ErpField>
            <ErpField label="심사일자" span={2}><input className="erp-input" value={formatDate(service.JUDGE_DT)} readOnly /></ErpField>
            <ErpField label="심사상태" span={2}><select className="erp-input" value={service.JUDGE_ST || ''} disabled={!judgeEditable} onChange={event => setService(previous => ({ ...previous, JUDGE_ST: event.target.value }))}><option value=""></option>{(codes.JG_ST || []).map(code => <option key={code.CODE_ID} value={code.CODE_ID}>{code.CODE_NM}</option>)}</select></ErpField>
        </div><div className="erp-row">
            <ErpField label="반려사유" span={4}><input className="erp-input" value={service.RETURN_TX || ''} disabled={!judgeEditable} onChange={event => setService(previous => ({ ...previous, RETURN_TX: event.target.value }))} /></ErpField>
        </div></ErpSection>

        <ErpSection title="저당권자 정보" className="ce-request-section"><div className="mort-form-grid">
            <label><span className="ce-field-label">성명(상호)</span><input value={company.COMPANY_NM || ''} readOnly /></label><label><span className="ce-field-label">등록번호</span><input value={company.COMPANY_NO || ''} readOnly /></label><label><span className="ce-field-label">사업자번호</span><input value={company.BIZ_NO || ''} readOnly /></label>
            <label className="wide"><span className="ce-field-label">주소</span><input value={`${company.ADDRESS || ''} ${company.ADDRESS_DT || ''}`.trim()} readOnly /></label><label><span className="ce-field-label">우편번호</span><input value={company.POST_NO || ''} readOnly /></label>
        </div></ErpSection>

        <ErpSection title="저당정보" className="ce-request-section"><div className="mort-form-grid">
            <label><span className="ce-field-label">차량번호 <span className="ce-required-mark" aria-hidden="true">*</span></span><input className="ce-required-input" aria-required="true" value={mortgage.CAR_NO || ''} disabled={!formEditable} maxLength={16} onChange={event => changeCarNo(event.target.value)} /></label>
            <label className="ce-bond-field"><span className="ce-field-label">채권가액(채권최고액) <span className="ce-required-mark" aria-hidden="true">*</span></span><input className="ce-required-input" aria-required="true" type="text" inputMode="numeric" value={formatAmount(mortgage.BOND_AMT)} disabled={!formEditable} onChange={event => changeBond(event.target.value)} /></label>
            <label><span className="ce-field-label">을부번호</span><input value={formatEulbuNo(carInfo.EULBU_NO)} disabled={!formEditable} maxLength={20} placeholder="____-________-______" style={{ textAlign: 'center' }} onChange={event => setCarInfo(previous => ({ ...previous, EULBU_NO: event.target.value.replace(/[-\s]/g, '').slice(0, 18) }))} /></label>
            <label><span className="ce-field-label">전자납부번호</span><input value={formatElectronicNo(electronicNo)} inputMode="numeric" placeholder="_____-_-____-_________" style={{ textAlign: 'center' }} disabled={!isGovt || !['S_REQ', 'J_REQ'].includes(service.JUDGE_ST || '')} maxLength={22} onChange={event => setElectronicNo(event.target.value.replace(/\D/g, '').slice(0, 19))} /></label>
        </div></ErpSection>

        <ErpSection title="결제 정보" className="ce-request-section"><div className="mort-form-grid payment">
            <label><span className="ce-field-label">결제자명</span><input value={mortgage.PAY_NM || ''} disabled={!formEditable} maxLength={50} onChange={event => updateMortgage('PAY_NM', event.target.value)} /></label>
            <label><span className="ce-field-label">휴대폰번호</span><div className="inline"><input type="tel" inputMode="numeric" value={mortgage.PAY_HP_NO || ''} disabled={!formEditable} maxLength={13} onChange={event => updateMortgage('PAY_HP_NO', formatPhone(event.target.value))} /><button type="button" className="btn-erp sm light" onClick={sendSms} disabled={!service.SERVICE_ID || !mortgage.VBANK_NO || ['W_REQ', 'B_REQ', 'SAV'].includes(service.PROC_ST)}>SMS발송</button></div></label>
            <label><span className="ce-field-label">납부방법</span><div className="payment-method-control"><select value={mortgage.PAY_ME || ''} disabled={!formEditable} onChange={event => updateMortgage('PAY_ME', event.target.value)}>{(codes.PAYME || []).map(code => <option key={code.CODE_ID} value={code.CODE_ID}>{code.CODE_NM}</option>)}</select><span className="fee-month-check"><input type="checkbox" checked={mortgage.PAY_TP === 'MON'} disabled={!feeMonthEditable} onChange={event => updateMortgage('PAY_TP', event.target.checked ? 'MON' : 'GUN')} />수수료 월납</span></div></label>
            <label><span className="ce-field-label">납부상태</span><input value={codeName('PAYST', mortgage.PAY_ST)} readOnly /></label>
            <label><span className="ce-field-label">가상계좌</span><div className="inline"><select value={mortgage.VBANK_CD || ''} disabled><option value="">은행</option>{(codes.BANK || []).map(code => <option key={code.CODE_ID} value={code.CODE_ID}>{code.CODE_NM}</option>)}</select><input value={mortgage.VBANK_NO || ''} readOnly /></div></label>
            <label><span className="ce-field-label">총 금액</span><div className="inline ce-amount-control"><input className="ce-amount-input" value={formatAmount(totalAmount)} readOnly /><span className="ce-amount-unit">원</span></div></label>
        </div><div className="receipt-button-row">{smsInfo.SEND_TIME && <span>SMS 발송: {smsInfo.SEND_TIME}</span>}<button type="button" className="btn-erp sm light" onClick={() => setReceiptOpen(true)} disabled={mortgage.PAY_ST !== 'Y'}>납부영수증</button></div>
        <table className="mort-info-table"><thead><tr><th>결제종류</th><th>전자납부번호(가상계좌번호)</th><th>결제금액</th><th>입금여부</th><th>결제일시</th></tr></thead><tbody>{payments.map((row, index) => <tr key={`${row.PAY_KD}-${index}`}><td>{codeName('PAYKD', row.PAY_KD)}</td><td>{row.VBANK_NO}</td><td className="amount">{formatAmount(row.PAY_AMT)}</td><td>{codeName('PAYST', row.PAY_ST)}</td><td>{row.PAY_DT}</td></tr>)}</tbody></table></ErpSection>

        {modifyOpen && <div className="mort-memo-overlay" onMouseDown={() => setModifyOpen(false)}><div className="mort-memo-dialog" role="dialog" aria-modal="true" aria-label="건설기계 정보 변경" onMouseDown={event => event.stopPropagation()}>
            <div className="mort-memo-title"><strong>정보 변경</strong><button type="button" onClick={() => setModifyOpen(false)}>×</button></div>
            <label>구분<select value={modifyTab} onChange={event => { setModifyTab(event.target.value); setModifyValue(''); }}><option value="1">갑부 - 처리상태</option><option value="2">을부 - 등록번호</option></select></label>
            <label>변경 값<input autoFocus value={modifyValue} onChange={event => setModifyValue(event.target.value)} onKeyDown={event => event.key === 'Enter' && saveModifiedInfo()} /></label>
            <div className="mort-memo-actions"><button type="button" onClick={saveModifiedInfo}>확인</button><button type="button" onClick={() => setModifyOpen(false)}>취소</button></div>
        </div></div>}
        {receiptOpen && <MortErsReceiptViewer rows={receiptRows} onClose={() => setReceiptOpen(false)} />}
    </div>;
}

export default CeMortErsRequest;

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { AgGridReact } from 'ag-grid-react';
import { ModuleRegistry, AllCommunityModule } from 'ag-grid-community';
import 'ag-grid-community/styles/ag-theme-alpine.css';
import { gf } from '../../utils/utils';
import { selectBranchRegistrationOptions } from '../../utils/branchRegistrationOptions';
import ErpField from '../common/ErpField';
import ErpSection from '../common/ErpSection';
import CommonSelect from '../common/CommonSelect';
import AddressSearchModal from '../common/AddressSearchModal';
import Wb001PlateModal from './Wb001PlateModal';
import { isWb001ReceiptReady } from './Wb001PaymentReceipt';
import WaNewcarAttachModal from '../../wa/pages/newcar/WaNewcarAttachModal';
import { getAttachPolicy, getNtaxAttachPolicy, SIGN_DOC } from '../../policy/attachPolicy';
import { initialOwnerInfo1 } from './newcarInitial';
import { applyWOwnerDefaults, calculateWEstimate, canEditSubmittedW, canEditW, estimateWInputs, exemptionWGrade, fieldLabels, formatWBusinessNo, formatWPhoneNo, gradeTargets, hasWActualCharge, isBeforeWReview, isWCorporatePlateTarget, leaseCompanyBase, leaseCompanyName, normalizeWData, pdfWChanges, requiredWFields, selectWLeaseCompany, validateW, withWb001PlateFee } from './newcarRequestW';
import { EXEMPTION_GRADE_CODES_BY_TARGET, formatAmount } from '../../wa/pages/newcar/newcarAmountCalculator';
import './NewcarRequest.css';

const REQUEST_PATH = '/newcar/newcar-request-w';
const SHOW_PLATE_SELECTION_BUTTON = false;
const refundFields = ['RT_BANK_CD', 'RETURN_NO', 'RETURN_NM'];
const submittedTaxFields = ['GUBUN', 'REG_NO', 'NAME', 'COMPANY_NM', 'PHONE_NO', 'ADDR', 'ADDR_DT', 'POST_NO',
    'BUSINESS_TYPE', 'INDUSTRY_TYPE', 'MAIL1', 'MAIL2'];
const payLabels = { ACQ: '취득세', BFEE: '채권취급수수료', BOND: '채권', FEE: '등록수수료', INJI: '인지세', SPARE: '예비비', STAMP: '증지대', TNUM: '번호판대', UNUM: '번호판대행', UREG: '등록면허세' };
const codeGroups = ['SGB', 'PR_ST', 'JG_ST', 'TASK', 'BOND', 'NTTCD', 'NTTGR', 'NTWHO', 'REGGB', 'NUMGB', 'NUMST', 'PAYST', 'PAYME', 'BANK', 'FUEL', 'NHOLE', 'NSEAL', 'CARM', 'TUSE', 'EMAIL'];
// WB001 감면 첨부 안내 제외 코드: 00=미적용, 09=교환자동차, 12=JSA 거주자.
// 추가로 안내를 생략할 대상은 아래 목록에 NTTCD 코드 문자열만 추가한다. 서류 정책·계산에는 영향을 주지 않는다.
const NTAX_GUIDE_EXCLUDED_CODES = new Set(['00', '09', '12']);
const cashCertificateFields = ['CARID_NO', 'CAR_NM', 'REG_NO', 'ADDRESS'];
// v2.2 14·16페이지의 사전 입력 색상은 신청 필수값 검증과 별도로 표시한다.
const leaseRequiredFields = ['TASK_CD', 'BUY_AMT', 'REGIST_DATE', 'FOM_NM', 'LINK_ID', 'NTAX_TRGET_CD', 'BOND_DC',
    'PAY_NM', 'PAY_HP_NO', 'RETURN_NM', 'RT_BANK_CD', 'RETURN_NO', 'MPHONE_NO'];
const normalLeaseContractorFields = ['DEBTOR_NM', 'DEBTOR_GB', 'DEBTOR_TEL_NO', 'DEBTOR_REG_NO'];
const ownerTypeLabels = { R: '개인(개인사업자 포함)', B: '법인사업자', F: '외국인' };
const userLeaseRequiredFields = ['RATIO_NO', 'REG_GB', 'OWNER_NM', 'BASE_ADDRESS', 'IMSIGV_DT'];
const corporatePlateHelp = '공급가액(VAT 미포함) 8천만원 이상 법인 소유 차량은 법인번호판을 선택해 주세요. (리스의 경우 리스계약자가 법인이면 법인번호판 확인 필요)';
const nstHelp = 'NST 번호는 STS 화면 상세정보 [요약]-[차량 세부 정보]-[추가 정보 보기] 클릭 시 확인 가능합니다.\n\n앞 6자리 숫자를 입력해 주세요.\n\n예시) 17431312-KR1 → 174313';
const baseAddressHelp = '등록증에 들어갈 주소를 입력해주세요.\n- 개인(개인사업자) : 소유자주소 입력\n- 법인 : 지점 등 소유자주소(본점주소)와 상이한 경우 해당 주소 입력';
const certificateVehicleFields = ['CAR_NM', 'CARID_NO', 'BUY_AMT', 'MADE_DT', 'REGIST_DATE'];
const certificateOwnerFields = ['OWNER_NM', 'REG_GB', 'REG_NO', 'RATIO_NO', 'ADDRESS', 'ADDRESS_DT', 'POST_NO', 'BASE_ADDRESS', 'BASE_ADDRESS_DT', 'BASE_POST_NO'];
const certificateJointFields = ['DEBTOR_NM', 'DEBTOR_GB', 'DEBTOR_REG_NO', 'DEBTOR_RATIO', 'DEBTOR_ADDR', 'DEBTOR_ADDR_DT', 'DEBTOR_ROAD_CD'];
const submittedCertificateFields = ['CARID_NO', 'CAR_NM', 'BUY_AMT', 'MADE_DT', 'OWNER_NM', 'REG_NO', 'ADDRESS', 'ADDRESS_DT', 'POST_NO'];
const certificateReviewFields = ['CARID_NO', 'BUY_AMT', 'REGIST_DATE', 'OWNER_NM', 'REG_NO'];
const manualFields = [
    ['carName', '차명'], ['carIdNo', '차대번호', 'text', '[A-HJ-NPR-Za-hj-npr-z0-9]{17}'],
    ['manufactureDate', '제작연월일', 'date'], ['firstTransferDate', '최초양도연월일', 'date'],
    ['supplyAmount', '공급가액(원)', 'text', '[1-9][0-9]{0,11}'], ['ownerName', '성명 / 상호', 'text', '[^,，]+'],
    ['ownerRegNo', '등록번호', 'text', '[0-9]{6}-?[0-9]{7}'], ['ownerAddress', '소유자 주소']
];
const certificateCompareValue = (name, value) => {
    const text = String(value ?? '').trim();
    if (name === 'BUY_AMT') {
        const amount = text.replace(/,/g, '');
        return Number(amount) === 0 ? '' : amount;
    }
    if (name === 'REG_NO') return text.replace(/\D/g, '');
    if (name === 'CARID_NO') return text.toUpperCase();
    return text;
};
const certificateLabels = { CAR_NM: '차명', OWNER_NM: '성명 / 상호', DEBTOR_NM: '성명 / 상호', DEBTOR_GB: '등록구분', DEBTOR_REG_NO: '등록번호',
    RATIO_NO: '소유 비율', DEBTOR_RATIO: '소유 비율', ADDRESS: '주소', DEBTOR_ADDR: '주소', ADDRESS_DT: '상세주소',
    BASE_ADDRESS: '사용본거지', BASE_ADDRESS_DT: '사용본거지 상세주소', BASE_POST_NO: '사용본거지 우편번호',
    DEBTOR_ADDR_DT: '상세주소', POST_NO: '우편번호', DEBTOR_ROAD_CD: '우편번호', MADE_DT: '제작연월일' };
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
const nstFields = {
    MADE_YY: '연식', GETIN_NO: '승차정원', CAR_CC: '배기량', FUEL_CD: '사용연료', CAR_KD: '차종',
    FOM_NM: '원동기형식', SPMNNO: '형식승인번호', COLOR_GB: '색상 구분', MULTI_PURPOSE_YN: '다목적차량',
    CARLENGTH: '길이(mm)', CARWIDTH: '너비(mm)', CARHEIGHT: '높이(mm)', CARPAYLOAD: '적재량(kg)',
    CARWEIGHT: '중량(kg)', CAR_US_KD: '용도', CAR_KD_CD: '차종코드', CAR_CD: '차량코드', LOW_POLLUTION_YN: '저공해'
};
const paymentColumns = [
    { headerName: '결제종류', field: 'PAY_KD', width: 150, valueFormatter: p => payLabels[p.value] || p.value },
    { headerName: '전자납부번호(가상계좌)', field: 'VBANK_NO', flex: 1 },
    { headerName: '결제여부', field: 'PAY_OP', width: 120, valueFormatter: p => p.value === 'Y' ? '납부' : '미납' },
    { headerName: '예상금액', field: 'PRE_PAY_AMT', width: 130, cellClass: 'ag-right-cell', valueFormatter: p => Number(p.value || 0).toLocaleString() },
    { headerName: '결제금액', field: 'PAY_AMT', width: 130, cellClass: 'ag-right-cell', valueFormatter: p => Number(p.value || 0).toLocaleString() },
    { headerName: '결제상태', field: 'PAY_ST', width: 120, valueFormatter: p => p.value === 'Y' ? '입금' : '미입금' },
    { headerName: '결제일시', field: 'PAY_DT', width: 200, valueFormatter: p => p.value || '-' }
];

const NewcarRequest_W = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const [data, setData] = useState(() => normalizeWData());
    const [codes, setCodes] = useState({});
    const [tab, setTab] = useState('owner');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [nstMessage, setNstMessage] = useState('');
    const [nstChoices, setNstChoices] = useState(null);
    const [pickedSpec, setPickedSpec] = useState('');
    const [imageUploadEnabled, setImageUploadEnabled] = useState(false);
    useEffect(() => {
        let active = true;
        axios.get('/api/newcar/production-certificate-options').then(response => {
            if (active) setImageUploadEnabled(response.data?.success === true && response.data?.data?.imageUploadEnabled === true);
        }).catch(() => {});
        return () => { active = false; };
    }, []);
    const [modal, setModal] = useState('');
    const [platePopup, setPlatePopup] = useState(null);
    const [expiredPlateId, setExpiredPlateId] = useState('');
    const [secondOwner, setSecondOwner] = useState(false);
    const [directEmail, setDirectEmail] = useState([false, false]);
    const [addressTarget, setAddressTarget] = useState(null);
    const [certificate, setCertificate] = useState(null);
    const [preview, setPreview] = useState(null);
    const [estimatePreview, setEstimatePreview] = useState(null);
    const [confirmedEstimate, setConfirmedEstimate] = useState(null);
    const [paperUrl, setPaperUrl] = useState('');
    const paperFrame = useRef(null);
    const loadedKey = useRef('');
    const loadedData = useRef(null);
    const savingRef = useRef(false);
    const formRef = useRef(null);
    const fileRef = useRef(null);
    const nstLookup = useRef(null);
    const nstApplied = useRef(null);
    useEffect(() => () => nstLookup.current?.abort(), []);
    // WB001 안내 이력은 화면 메모리에만 두며 저장 데이터·공용 팝업·WB002에는 추가하지 않는다.
    const ownerGuides = useRef({});
    const plateGuide = useRef({ pending: false, amountEdited: false, signature: '', selectionVersion: 0 });
    const { dsService: service, dsNewCar: car, dsCarNoDetach: detach, dsTaxReceipt: tax } = data;
    const isCashPurchase = car.TASK_CD === 'NORML' && car.PROC_CD === 'I';
    const isNormalLease = car.TASK_CD === 'LEASE' && car.PROC_CD === 'I';
    const isUserLease = car.TASK_CD === 'LEASE' && car.PROC_CD === 'C';
    const isChoosingPurchaseType = !car.TASK_CD || (car.TASK_CD === 'LEASE' && !isNormalLease && !isUserLease);
    const leaseBases = data.dsBaseList || [];
    const selectedLease = leaseBases.find(row => String(row.BASE_ID) === String(car.BASE_BRANCH_ID));
    const selectedLeaseBase = isUserLease ? leaseCompanyBase(leaseBases, selectedLease) : undefined;
    const vbankName = (codes.BANK || []).find(row => row.CODE_ID === car.VBANK_CD)?.CODE_NM;
    const selectedBranch = (data.dsBranchList || []).find(row => row.COMPANY_ID === service.COMPANY_ID && row.BRANCH_ID === service.BRANCH_ID);
    // 접수건의 회사·지점이 우선이며 신규 작성 시 초기 사용자 정보를 사용한다.
    // 공용 함수는 설정값만 반환하고, WB001 요소의 표시 여부는 이 화면에서 결정한다.
    const branchOptions = selectBranchRegistrationOptions(data.dsBranchList,
        service.COMPANY_ID || data.dsUserInfo.COMPANY_ID, service.BRANCH_ID || data.dsUserInfo.BRANCH_ID);
    const editable = canEditW(service) && data.dsUserInfo.COMPANY_ID === 'WB001' && !busy;
    const canEditSubmitted = Boolean(service.SERVICE_ID) && data.dsUserInfo.COMPANY_ID === 'WB001' && !busy
        && canEditSubmittedW(service);
    const canEditLimitedFields = editable || canEditSubmitted;
    const linked = Boolean(detach.NUMPLATE_MSG_TOKEN);
    const waitSeconds = detach.SP_WAIT_SECONDS;
    useEffect(() => {
        setExpiredPlateId('');
        if (waitSeconds == null || !service.SERVICE_ID || car.REQ_CAR_NO) return;
        const timer = setTimeout(() => setExpiredPlateId(service.SERVICE_ID), Number(waitSeconds) * 1000);
        return () => clearTimeout(timer);
    }, [service.SERVICE_ID, waitSeconds, car.REQ_CAR_NO]);
    const canTakeOver = linked && waitSeconds != null && !car.REQ_CAR_NO
        && (Number(waitSeconds) === 0 || expiredPlateId === service.SERVICE_ID);
    const canPickPlate = linked ? (editable || (canEditSubmitted && isBeforeWReview(service))) && canTakeOver : editable;
    const submittedCertificate = ['P_REQ', 'PREND', 'P_END'].includes(service.PROC_ST);
    const compareCertificate = data.dsUserInfo.COMPANY_ID === 'WB001';
    const vinMismatch = compareCertificate && preview?.values && certificateCompareValue('CARID_NO', car.CARID_NO)
        && certificateCompareValue('CARID_NO', car.CARID_NO) !== preview.values.dsNewCar.CARID_NO;
    const canUploadCertificate = data.dsUserInfo.COMPANY_ID === 'WB001' && !busy
        && (submittedCertificate || (editable && ['INPUT', 'SAV'].includes(service.PROC_ST || 'INPUT')));
    const required = requiredWFields(data);
    const jointRequired = Number(car.RATIO_NO) < 100;
    const update = (key, name, value) => setData(previous => {
        const record = { ...previous[key], [name]: value,
            // 현금/할부는 NORML+I로 저장하고, 리스는 일반과 이용자명의 중 직접 선택한다.
            ...(key === 'dsNewCar' && name === 'TASK_CD' ? {
                PROC_CD: value === 'NORML' ? 'I' : '',
                ...(value === 'LEASE' ? { RATIO_NO: '100', REG_GB: 'B' } : {})
            } : {}),
            ...(key === 'dsNewCar' && name === 'PROC_CD' && value === 'C' ? { BASE_BRANCH_ID: '' } : {}),
            ...(key === 'dsNewCar' && name === 'NTAX_TRGET_CD' ? { NTAX_TRGET_GR_CD: exemptionWGrade(value, previous.dsNewCar.NTAX_TRGET_GR_CD) } : {}) };
        const next = { ...previous, [key]: record };
        // 결제정보는 대표소유자·리스사 정보를 따르며 계약자 정보와 환급계좌 예금주는 별도로 유지한다.
        return { ...next, dsNewCar: applyWOwnerDefaults(previous.dsNewCar, next.dsNewCar,
            previous.dsOwnerInfo.DEBTOR_TEL_NO, next.dsOwnerInfo.DEBTOR_TEL_NO) };
    });

    const checkCorporatePlate = useCallback(async current => {
        const n = current.dsNewCar;
        const guide = plateGuide.current;
        const corporate = isWCorporatePlateTarget(current);
        const applied = nstApplied.current;
        // NST로 고른 기본값은 공급가액·소유자 구분이 나중에 바뀌어도 다시 맞춘다.
        if (applied && applied.nst === n.FOM_NM && applied.plateBefore != null && !n.REQ_CAR_NO && !n.CAR_NO) {
            const plate = corporate ? 'FG' : applied.basePlate;
            if (n.NUMPLATE_GB !== plate) {
                setData(previous => previous !== current ? previous
                    : { ...previous, dsNewCar: { ...n, NUMPLATE_GB: plate } });
            }
            return;
        }
        if (!corporate || ['FG', '2G'].includes(n.NUMPLATE_GB)) {
            guide.signature = '';
            return;
        }
        const signature = JSON.stringify([n.TASK_CD, n.PROC_CD, n.REG_GB, current.dsOwnerInfo.DEBTOR_GB,
            n.BUY_AMT, n.NUMPLATE_GB, n.REQ_CAR_NO, n.CAR_NO]);
        if (guide.signature === signature) return;
        guide.signature = signature;
        // 이미 선택·등록된 차량번호는 임의로 해제하거나 번호판 종류만 바꾸지 않는다.
        if (n.REQ_CAR_NO || n.CAR_NO) {
            await gf.alert('공급가액 8천만원 이상 법인 차량입니다. 선택된 차량번호는 유지됩니다. 법인번호판 여부를 확인하고 필요한 경우 번호를 다시 선택해 주세요.');
            return;
        }
        if (n.NUMPLATE_GB) {
            if (!await gf.confirm('공급가액 8천만원 이상 법인 차량입니다. 번호판 종류를 법인 필름으로 변경하시겠습니까?')) return;
        } else {
            await gf.alert('공급가액 8천만원 이상 법인 차량으로 번호판 종류를 법인 필름으로 설정합니다.');
        }
        // 안내 중 다른 값을 수정하거나 다른 신청건을 열었으면 이전 확인 결과를 적용하지 않는다.
        setData(previous => plateGuide.current !== guide || previous.dsNewCar !== n || previous.dsOwnerInfo !== current.dsOwnerInfo
            ? previous : { ...previous, dsNewCar: { ...n, NUMPLATE_GB: 'FG' } });
    }, []);
    useEffect(() => {
        if (!editable || !plateGuide.current.pending) return;
        plateGuide.current.pending = false;
        checkCorporatePlate(data);
    }, [data, editable, checkCorporatePlate]);

    const ownerGuideTarget = key => editable && (key === 'dsNewCar' ? !isNormalLease
        : !isUserLease && (key === 'dsOwnerInfo' ? isNormalLease || jointRequired : key === 'dsOwnerInfo1' && jointRequired && secondOwner));
    const showMinorGuide = (key, value) => {
        const guide = ownerGuides.current[key];
        // 조회·단순 포커스 이동으로는 안내하지 않는다. 사용자가 등록번호를 수정한 뒤 벗어날 때만 판단한다.
        if (!ownerGuideTarget(key) || !guide?.pending) return;
        guide.pending = false;
        const gb = data[key][key === 'dsNewCar' ? 'REG_GB' : 'DEBTOR_GB'];
        const number = String(value || '').replace(/\D/g, '');
        const birth = number.slice(0, 6);
        const signature = `${gb}:${birth}`;
        if (guide.signature === signature) return;
        guide.signature = signature;
        if (!['R', 'F'].includes(gb) || birth.length !== 6) return;
        // 기존 gf.isMinor의 출생연도 기준을 유지하되 잘못된 월·일과 미래 생일은 안내 대상에서 제외한다.
        const today = new Date();
        const yy = Number(birth.slice(0, 2)), month = Number(birth.slice(2, 4)), day = Number(birth.slice(4, 6));
        const year = yy <= today.getFullYear() % 100 ? 2000 + yy : 1900 + yy;
        const birthday = new Date(year, month - 1, day);
        if (birthday.getFullYear() !== year || birthday.getMonth() !== month - 1 || birthday.getDate() !== day || birthday > today) return;
        if (gf.isMinor(number)) gf.alert('[첨부서류] 버튼을 눌러 미성년자 등록 서류를 첨부해 주세요.', '첨부서류 요청');
    };

    const load = useCallback(async (id = '', specKey = '') => {
        nstLookup.current?.abort();
        nstApplied.current = null;
        setNstChoices(null);
        setNstMessage('');
        setBusy(true); setMessage('');
        try {
            const response = await axios.get(id ? `/api/newcar/detail/${encodeURIComponent(id)}` : '/api/newcar/init');
            if (!response.data?.success) throw new Error(response.data?.message || '신청 정보를 불러오지 못했습니다.');
            const next = normalizeWData(gf.formatDateFields(response.data.data));
            if (next.dsUserInfo.COMPANY_ID !== 'WB001') throw new Error('WB001 담당자만 사용할 수 있습니다.');
            if (!id) Object.assign(next.dsNewCar, { TASK_CD: '', PROC_CD: '' });
            const car = next.dsNewCar;
            if (specKey) car.NST_SPEC_KEY = specKey;
            if (canEditW(next.dsService) && car.TASK_CD === 'LEASE' && car.PROC_CD === 'C' && car.BASE_BRANCH_ID) {
                next.dsNewCar = applyWOwnerDefaults(car, car, '', next.dsOwnerInfo.DEBTOR_TEL_NO);
            }
            setData(next); setSecondOwner(Boolean(next.dsOwnerInfo1.DEBTOR_NM || Number(next.dsOwnerInfo1.DEBTOR_RATIO) > 0));
            loadedData.current = next;
            ownerGuides.current = {};
            setDirectEmail([false, false]);
            plateGuide.current = { pending: false, amountEdited: false, signature: '', selectionVersion: 0 };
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
    const save = async (action = 'SAVE', supplied = data, requestEstimate = null) => {
        if (savingRef.current || !editable) return false;
        if (action === 'REQUEST' && detach.SP_LOOKED_UP === 'Y' && !supplied.dsNewCar.REQ_CAR_NO) {
            gf.alert('차량번호 조회 이력이 있습니다. 차량번호를 선택한 후 신청해 주세요.');
            return false;
        }
        const nst = supplied.dsNewCar.FOM_NM ?? '';
        if (action !== 'DELETE' && nst && nst !== loadedData.current?.dsNewCar.FOM_NM && !/^[0-9]{6}$/.test(nst)) {
            focusError({ key: 'dsNewCar', name: 'FOM_NM', message: 'NST는 숫자 6자리로 입력해 주세요.' });
            return false;
        }
        // 계약자명 입력칸이 없는 현금/할부·이용자명의 리스는 기존 계약자명이 비어 있을 때만 대표소유자명으로 채운다.
        const requestData = action !== 'DELETE' && (isCashPurchase || isUserLease) && !String(supplied.dsCarNoDetach.CUSTOMER_NM || '').trim()
            ? { ...supplied, dsCarNoDetach: { ...supplied.dsCarNoDetach, CUSTOMER_NM: supplied.dsNewCar.OWNER_NM } }
            : supplied;
        const error = action === 'DELETE' ? null : validateW(requestData, action);
        if (error) { focusError(error); return false; }
        // 신청 버튼은 검증을 통과한 뒤 계산하고, 금액 확인 버튼에서만 계산 결과와 함께 전송한다.
        if (action === 'REQUEST' && !requestEstimate) return showEstimate(true);
        const estimate = action === 'REQUEST' ? requestEstimate : confirmedEstimate;
        if (action !== 'DELETE' && estimate && JSON.stringify(estimate.inputs) !== JSON.stringify(estimateWInputs(supplied.dsNewCar))) {
            setTab('owner'); setMessage('예상금액계산 후 확인을 눌러 주세요. 계산 조건이 변경되면 다시 계산해야 합니다.'); return false;
        }
        if (action === 'DELETE' && !await gf.confirm('신청건을 삭제하시겠습니까?')) return false;
        if (savingRef.current) return false;
        savingRef.current = true; setBusy(true); setMessage('');
        try {
            if (action === 'DELETE' && car.REQ_CAR_NO && await gf.confirm(`선택한 번호판 ${car.REQ_CAR_NO}도 미사용 처리하시겠습니까?`)) {
                await axios.post('/api/newcar/updateNumplateUseYn', { serviceId: service.SERVICE_ID, carNo: car.REQ_CAR_NO });
                update('dsNewCar', 'REQ_CAR_NO', '');
            }
            const request = JSON.parse(JSON.stringify(requestData));
            if (estimate && action !== 'DELETE') {
                request.dsEstimate = { INPUTS: estimate.inputs, NTAX_APPLC_CD: estimate.ntaxApplyCode,
                    BOND_DISCOUNT_RATE: estimate.bondDiscountRate };
            }
            // 표시용 구분 문자는 제거하되 계좌·등록번호의 앞자리 0은 유지한다.
            for (const key of ['dsNewCar', 'dsOwnerInfo', 'dsOwnerInfo1', 'dsTaxReceipt']) {
                const fields = key === 'dsNewCar' ? ['REG_NO', 'BIZ_NO', 'MPHONE_NO', 'TEL_NO', 'PAY_HP_NO', 'RETURN_NO']
                    : key === 'dsTaxReceipt' ? ['REG_NO', 'PHONE_NO'] : ['DEBTOR_REG_NO', 'DEBTOR_BIZ_NO', 'DEBTOR_TEL_NO', 'DEBTOR_MPHONE_NO'];
                fields.forEach(name => { if (request[key][name] != null) request[key][name] = String(request[key][name]).replace(/\D/g, ''); });
            }
            const body = new FormData();
            if (certificate?.manual && action !== 'DELETE') request.dsManualCertificate = certificate.manual;
            body.append('request', new Blob([JSON.stringify(request)], { type: 'application/json' })); body.append('action', action);
            if (certificate && action !== 'DELETE') body.append('productionCertificate', certificate.file);
            const response = await axios.post('/api/newcar/w/process', body);
            if (!response.data?.success || Number(response.data?.data?.RESULT_CD) < 0) throw new Error(response.data?.data?.MESSAGE || '처리를 완료하지 못했습니다.');
            const id = response.data.data.SERVICE_ID;
            setData(previous => ({ ...previous, dsService: { ...previous.dsService, SERVICE_ID: id } }));
            setCertificate(null);
            loadedKey.current = `${id}:`; navigate(REQUEST_PATH, { replace: true, state: { receiptNo: id } });
            const refreshed = await load(id, supplied.dsNewCar.NST_SPEC_KEY);
            if (refreshed && action === 'SAVE' && confirmedEstimate
                && JSON.stringify(confirmedEstimate.inputs) === JSON.stringify(estimateWInputs(loadedData.current.dsNewCar))) setConfirmedEstimate(confirmedEstimate);
            if (action === 'REQUEST') setModal('requestComplete');
            setMessage(refreshed ? (action === 'REQUEST' ? '' : action === 'DELETE' ? '삭제되었습니다.' : '저장되었습니다.')
                : '처리는 완료됐지만 다시 조회하지 못했습니다. 새로고침해 주세요.');
            return true;
        } catch (error) { setMessage(error.response?.data?.message || error.message || '처리 중 오류가 발생했습니다.'); return false; }
        finally { savingRef.current = false; setBusy(false); }
    };
    const checkCertificatePurchaseType = () => {
        if (isCashPurchase || isNormalLease || isUserLease) return true;
        gf.alert('현금/할부, 리스 중 구입 조건을 먼저 선택 후 제작증을 업로드해 주세요. (리스의 경우 리스구분까지 선택 필요)', '구입 조건 선택 필요');
        return false;
    };
    const saveSubmitted = async () => {
        if (savingRef.current || !canEditSubmitted || !loadedData.current) return;
        const original = loadedData.current;
        const changed = (fields, current, previous) => Object.fromEntries(fields.flatMap(key => {
            const value = String(current?.[key] ?? '').trim();
            return value === String(previous?.[key] ?? '').trim() ? [] : [[key, value]];
        }));
        const request = { SERVICE_ID: service.SERVICE_ID };
        if (branchOptions.CARP_MAIL_YN === 'Y') Object.assign(request, changed(['CARP_MAIL'], car, original.dsNewCar));
        if (Object.keys(changed(refundFields, car, original.dsNewCar)).length) {
            request.refund = Object.fromEntries(refundFields.map(key => [key, String(car[key] ?? '').trim()]));
        }
        const taxChanges = changed(submittedTaxFields, tax, original.dsTaxReceipt);
        if (Object.keys(taxChanges).length) request.dsTaxReceipt = taxChanges;
        if (Object.keys(request).length === 1) { setMessage('변경된 정보가 없습니다.'); return; }
        savingRef.current = true; setBusy(true); setMessage('');
        try {
            const body = new FormData();
            body.append('request', new Blob([JSON.stringify(request)], { type: 'application/json' }));
            body.append('action', 'SAVE_SUBMITTED');
            const response = await axios.post('/api/newcar/w/process', body);
            if (!response.data?.success) throw new Error(response.data?.message || '신청 후 정보를 저장하지 못했습니다.');
            setMessage(await load(service.SERVICE_ID) ? '저장되었습니다.' : '저장했지만 다시 조회하지 못했습니다. 새로고침해 주세요.');
        } catch (error) { setMessage(error.response?.data?.message || error.message || '신청 후 정보를 저장하지 못했습니다.'); }
        finally { savingRef.current = false; setBusy(false); }
    };
    // OCR과 수동입력은 동일한 비교 화면을 거친다. 신청 후에는 금액과 예정일을 수정하지 않는다.
    const showCertificate = (file, extracted, manual = false) => {
        let values = pdfWChanges(car, extracted, { compareVin: compareCertificate });
        if (submittedCertificate) {
            values = { dsNewCar: Object.fromEntries(Object.entries(values.dsNewCar)
                .filter(([name]) => submittedCertificateFields.includes(name))) };
        }
        setMessage(''); setPreview({ file, values, manual: manual ? extracted : undefined }); setModal('pdf');
    };
    const submitManual = event => {
        event.preventDefault();
        const manual = Object.fromEntries(Array.from(new FormData(event.currentTarget), ([key, value]) => [key, value.trim()]));
        if (Object.values(manual).some(value => !value)) return gf.alert('제작증 항목을 모두 입력해 주세요.');
        manual.carIdNo = manual.carIdNo.toUpperCase();
        manual.ownerRegNo = manual.ownerRegNo.replace('-', '');
        const extracted = { ...manual, manufactureDate: manual.manufactureDate.replaceAll('-', ''),
            firstTransferDate: manual.firstTransferDate.replaceAll('-', '') };
        try { showCertificate(preview.file, extracted, true); }
        catch (error) { gf.alert(error.message); }
    };
    const selectPdf = async event => {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file || !canUploadCertificate || !checkCertificatePurchaseType()) return;
        if (!(imageUploadEnabled ? /\.(pdf|jpe?g|png)$/i : /\.pdf$/i).test(file.name) || file.size > 10 * 1024 * 1024) { setMessage(imageUploadEnabled ? '10MB 이내의 PDF, JPG 또는 PNG 한 개를 선택해 주세요.' : '10MB 이내의 PDF 한 개를 선택해 주세요.'); return; }
        setBusy(true); setMessage('제작증 정보를 읽고 있습니다. 잠시 기다려 주세요.');
        try {
            const body = new FormData(); body.append('file', file);
            const response = await axios.post('/api/newcar/pdf-extract', body);
            if (compareCertificate && response.data?.manualEntry) {
                setMessage(''); setPreview({ file }); setModal('manualCertificate');
                return;
            }
            if (!response.data?.success) throw new Error(response.data?.message || '제작증 추출에 실패했습니다.');
            showCertificate(file, response.data.data || {});
        } catch (error) { setMessage(error.response?.data?.message || error.message || 'PDF를 읽지 못했습니다.'); }
        finally { setBusy(false); }
    };
    const saveSubmittedCertificate = async ({ file, values, manual }) => {
        if (savingRef.current || !canUploadCertificate) return;
        savingRef.current = true; setBusy(true); setMessage('');
        try {
            const body = new FormData();
            const confirmed = Object.fromEntries(['OWNER_NM', 'REG_NO']
                .filter(name => differences.some(item => item.name === name))
                .map(name => [name, certificateCompareValue(name, values.dsNewCar[name])]));
            body.append('request', new Blob([JSON.stringify({
                dsService: { SERVICE_ID: service.SERVICE_ID }, dsCertificateConfirmed: confirmed, dsManualCertificate: manual
            })], { type: 'application/json' }));
            body.append('action', 'CERTIFICATE');
            body.append('productionCertificate', file);
            const response = await axios.post('/api/newcar/w/process', body);
            if (!response.data?.success) throw new Error(response.data?.message || '제작증 정보를 저장하지 못했습니다.');
            setModal(''); setPreview(null);
            if (await load(service.SERVICE_ID)) setMessage('제작증을 반영했습니다.');
        } catch (error) {
            await gf.alert(error.response?.data?.message || error.message || '제작증을 반영하지 못했습니다.');
        } finally { savingRef.current = false; setBusy(false); }
    };
    // 빨간 표시와 확인창은 같은 비교 결과를 쓴다. 주소 변경으로 비워지는 상세주소도 포함한다.
    const differences = [];
    if (modal === 'pdf' && preview && compareCertificate) {
        for (const [record, fields] of Object.entries(preview.values)) {
            for (const [name, value] of Object.entries(fields)) {
                if (['BUBJUNG_CD', 'ADDR_INFO'].includes(name)) continue;
                const before = certificateCompareValue(name, data[record][name]);
                if (before && before !== certificateCompareValue(name, value)) {
                    const owner = record === 'dsOwnerInfo' ? '공동소유자 ' : record === 'dsOwnerInfo1' ? '공동소유자 2 ' : '';
                    differences.push({ record, name, label: owner + (certificateLabels[name] || fieldLabels[name] || name) });
                }
            }
        }
    }
    const showEstimate = async (requestOnConfirm = false) => {
        if (!editable || savingRef.current) return false;
        if (hasWActualCharge(data.dsPaymentList)) {
            setMessage('실제 부과금액이 수신된 신청건은 예상금액을 다시 반영할 수 없습니다.');
            return false;
        }
        savingRef.current = true;
        setBusy(true); setMessage('');
        try {
            if (requestOnConfirm) {
                const ownerPolicy = getAttachPolicy(car, data.dsOwnerInfo);
                const exemptionPolicy = getNtaxAttachPolicy(car, data.dsOwnerInfo);
                const required = new Map([...ownerPolicy.requiredDocs, ...exemptionPolicy.requiredDocs]
                    .map(doc => [doc.code, doc.name]));
                if (exemptionPolicy.needSign) required.set(SIGN_DOC.SIGN.code, SIGN_DOC.SIGN.name);
                if (required.size) {
                    if (!service.SERVICE_ID) {
                        setMessage('먼저 저장한 후 필수 첨부서류와 서명을 완료해 주세요.');
                        return false;
                    }
                    const response = await axios.get('/api/newcar/wa-attach-files', { params: { serviceId: service.SERVICE_ID } });
                    const uploaded = new Set((response.data.list ?? []).map(file => file.CODE));
                    const missing = [...required].filter(([code]) => !uploaded.has(code)).map(([, name]) => name);
                    if (missing.length) {
                        setMessage(`신청 전에 완료해 주세요. (${missing.join(', ')})`);
                        return false;
                    }
                }
            }
            const estimate = await calculateWEstimate(data, codes);
            setEstimatePreview({ ...estimate, requestOnConfirm, sourceNst: car.FOM_NM, sourceInputs: estimateWInputs(car) });
            setModal('estimate');
            return true;
        } catch (error) {
            if (error.response?.status === 409 && error.response.data?.message?.includes('NST')) {
                await lookupNst(car.FOM_NM, car.NUMPLATE_GB ?? '');
            }
            setMessage(error.response?.data?.message || error.message || '예상금액을 계산하지 못했습니다.');
            return false;
        } finally { savingRef.current = false; setBusy(false); }
    };
    const confirmEstimate = () => {
        if (savingRef.current) return;
        const estimate = estimatePreview;
        setEstimatePreview(null); setModal('');
        if (estimate.sourceNst !== car.FOM_NM || JSON.stringify(estimate.sourceInputs) !== JSON.stringify(estimateWInputs(car))) {
            setMessage('계산 조건이 변경되었습니다. 예상금액을 다시 계산해 주세요.');
            return;
        }
        // 계산에 쓴 원동기형식과 신청 화면에 저장하는 NST는 같은 이름의 필드를 사용한다.
        const next = { ...data, dsNewCar: { ...car, ...estimate.car, FOM_NM: car.FOM_NM,
            TOTAL_AMT: estimate.totalAmt, PREREG_AMT: estimate.totalAmt, BOND_AMT: estimate.bond,
            STANDARD_AMT: estimate.taxableStandard, NTAX_APPLC_CD: estimate.ntaxApplyCode }, dsPaymentList: estimate.updatedPaymentList };
        setData(next); setConfirmedEstimate(estimate);
        if (estimate.requestOnConfirm) save('REQUEST', next, estimate);
        else setMessage('예상금액을 화면에 반영했습니다. 저장·신청 시 결제정보에 저장됩니다.');
    };
    const showNumber = async () => {
        if (!service.SERVICE_ID) { setMessage('저장 후 번호를 선택할 수 있습니다.'); return; }
        if (!car.NUMPLATE_GB) { focusError({ key: 'dsNewCar', name: 'NUMPLATE_GB', message: '번호판 종류를 선택해 주세요.' }); return; }
        if (!canPickPlate) return;
        if (!linked && detach.SP_LOOKED_UP !== 'Y' && !await gf.confirm(
            '차량번호를 조회하면 신청 후 고객에게 번호선택 안내 문자가 발송되지 않습니다.\n조회 후에는 차량번호를 선택해야 신청할 수 있습니다.\n\n차량번호를 조회하시겠습니까?')) return;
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
        // 번호판 조회도 저장된 리스구분을 사용하므로 구분 변경 시 기존 저장 확인 절차를 거친다.
        const changed = ['CARID_NO', 'NUMPLATE_GB', 'TASK_CD', 'PROC_CD'].some(key => previous?.dsNewCar[key] !== car[key])
            || ['HOLE_YN', 'SEAL_YN'].some(key => previous?.dsCarNoDetach[key] !== detach[key]);
        if (changed && (!await gf.confirm('번호선택 조건이 변경되었습니다. 작성 내용을 저장한 뒤 번호를 조회하시겠습니까?') || !await save('SAVE', next))) return;
        setBusy(true);
        try {
            const { data: response } = await axios.post('/api/newcar/w/plates',
                { SERVICE_ID: service.SERVICE_ID, action: 'OPEN' });
            if (!response.success) throw new Error(response.message);
            if (response.data.direct) update('dsCarNoDetach', 'SP_LOOKED_UP', 'Y');
            setPlatePopup(response.data);
        } catch (error) {
            gf.alert(error.response?.data?.message || error.message || '번호판을 조회하지 못했습니다.');
        } finally { setBusy(false); }
    };
    const showPaper = async (tiff = false) => {
        const registered = new Date(`${service.JUDGE_DT}T00:00:00`);
        if (!service.SERVICE_ID || Number.isNaN(registered.getTime()) || registered > new Date()) {
            return gf.alert('등록이 완료되면 등록증 다운로드가 가능합니다.');
        }
        // 등록일로부터 7일째까지 허용하고 8일째 자정부터 제한한다.
        const expires = new Date(registered);
        expires.setDate(expires.getDate() + 8);
        if (Date.now() >= expires.getTime()) return gf.alert('등록일로부터 7일까지만 등록증 다운로드가 가능합니다.');
        setBusy(true);
        try {
            const endpoint = tiff ? '/api/newcar/w/carpaper/tif' : '/api/newcar/w/carpaper';
            const { data: file } = await axios.get(endpoint, { params: { serviceId: service.SERVICE_ID }, responseType: 'blob' });
            if (!file.size || file.type !== (tiff ? 'image/tiff' : 'application/pdf')) {
                return gf.alert('등록증 파일을 불러올 수 없습니다.');
            }
            const url = URL.createObjectURL(file);
            if (tiff) {
                const link = document.createElement('a');
                link.href = url;
                link.download = `${car.CAR_NO}.tif`;
                link.click();
                URL.revokeObjectURL(url);
            } else {
                setPaperUrl(url); setModal('paper');
            }
        } catch (error) {
            if (error.response?.status === 404) return gf.alert('해당 등록증 파일을 찾을 수 없습니다.');
            if (error.response?.status === 403) return gf.alert('등록증 조회 권한이 없습니다.');
            gf.alert(tiff ? '등록증 TIF 저장 중 오류가 발생했습니다.' : '등록증 미리보기를 불러오는 중 오류가 발생했습니다.');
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
        if (prefix === 'OWNER' || prefix === 'BASE') {
            // 주소를 다시 검색하면 리스사 선택 때 들어간 도로명코드도 새 주소에 맞춘다.
            patch[prefix === 'OWNER' ? 'RT_ACC_NM' : 'RT_ACC_NO'] = address.ROAD_CD || '';
            patch[prefix === 'OWNER' ? 'ADDR_INFO' : 'ADDR_INFO2'] = ['B', 'C'].includes(car.REG_GB)
                ? `${address.ROAD_CD || ''}þ${String(address.BUBJUNG_CD || '').substring(0, 8)}00þ${address.HJD_CD || ''}þ${address.JIHA_YN || '0'}þ${address.BUILDB_NO || '0'}þ${address.BUILDS_NO || '0'}þ${address.ADDR_DT || ''}þ` : '';
        }
        setData(previous => ({ ...previous, [key]: { ...previous[key], ...patch } })); setAddressTarget(null);
    };
    const updateEmail = (index, part, value) => {
        // WB001의 모든 구입 조건에서 CARP_MAIL 하나를 사용한다. 콤마 앞/뒤는 이메일 1/2다.
        // 이메일 1을 지워도 ',이메일2'의 빈 첫 자리를 유지하여 재조회 시 입력칸이 바뀌지 않게 한다.
        const emails = (car.CARP_MAIL || '').split(',');
        const pieces = (emails[index] || '').split('@');
        if (part === null) emails[index] = ''; // 해당 줄의 지우기만 처리하고 다른 이메일은 보존한다.
        else {
            pieces[part] = value.replace(/[@,\s]/g, '');
            emails[index] = (pieces[0] || pieces[1]) ? `${pieces[0] || ''}@${pieces[1] || ''}` : '';
        }
        update('dsNewCar', 'CARP_MAIL', emails.join(',').replace(/,+$/, ''));
    };
    const changeNst = async input => {
        const nst = input.replace(/[^0-9]/g, '').slice(0, 6);
        if (nst === (car.FOM_NM ?? '')) return;
        // 번호가 바뀌면 이전 조회를 취소해 다른 NST의 결과가 남지 않도록 한다.
        nstLookup.current?.abort();
        const applied = nstApplied.current;
        const restorePlate = applied?.plateBefore != null && !car.REQ_CAR_NO && !car.CAR_NO;
        nstApplied.current = null;
        setNstChoices(null);
        setNstMessage('');
        setConfirmedEstimate(null);
        setData(previous => {
            const current = previous.dsNewCar;
            return { ...previous, dsNewCar: { ...current, FOM_NM: nst, LOW_POLLUTION_KD: '',
                MADE_YY: '', GETIN_NO: '', NST_SPEC_KEY: '',
                ...(current.NST_SPEC_KEY ? { CAR_CC: '', CAR_KD: '', CAR_KD_CD: '', FUEL_CD: '', FM_NM: '', COLOR_GB: '', SPMNNO: '' } : {}),
                ...(restorePlate && !current.REQ_CAR_NO && !current.CAR_NO
                    ? { NUMPLATE_GB: applied.plateBefore } : {}) } };
        });
        if (nst.length !== 6) return;
        await lookupNst(nst, restorePlate ? applied.plateBefore : (car.NUMPLATE_GB ?? ''));
    };

    const lookupNst = async (nst, plateBefore) => {
        nstLookup.current?.abort();
        setNstMessage('');
        const request = new AbortController();
        nstLookup.current = request;
        const selectionVersion = plateGuide.current.selectionVersion;
        try {
            const { data: result } = await axios.get('/api/newcar/w/nst-spec', {
                params: { nst }, signal: request.signal
            });
            if (request.signal.aborted) return;
            if (!result?.success) throw new Error('NST 조회 실패');
            const spec = result.data || {};
            const context = { nst, plateBefore, selectionVersion, LOW_POLLUTION_KD: spec.LOW_POLLUTION_KD };
            if (spec.SPEC_OPTIONS?.length) {
                setNstChoices({ ...context, options: spec.SPEC_OPTIONS });
                setPickedSpec(spec.SPEC_OPTIONS.some(row => row.NST_SPEC_KEY === car.NST_SPEC_KEY) ? car.NST_SPEC_KEY : '');
                setModal('nst');
                return;
            }
            applyNst(spec, context);
            if (!spec.CAR_NM) setNstMessage(`NST ${nst}에 해당하는 차량제원이 없습니다.`);
        } catch {
            if (!request.signal.aborted) setNstMessage('NST 차량제원을 조회하지 못했습니다.');
        }
    };

    const applyNst = (spec, { nst, plateBefore, selectionVersion, LOW_POLLUTION_KD }) => {
        const name = spec.CAR_NM;
        const fuel = String(spec.FUEL_CD ?? '').trim().toLowerCase();
        setNstMessage('');
        setConfirmedEstimate(null);
        // 번호를 선택하기 전에는 법인 필름을 우선하고, 그 외에는 연료별 기본값을 사용한다.
        const basePlate = ['e', 'q', 'r'].includes(fuel) ? '7' : 'F';
        const setDefaultPlate = Boolean(name && fuel && !car.REQ_CAR_NO && !car.CAR_NO
            && selectionVersion === plateGuide.current.selectionVersion);
        if (name) nstApplied.current = { nst, basePlate, plateBefore: setDefaultPlate ? plateBefore : null };
        setData(previous => {
            const current = previous.dsNewCar;
            if (current.FOM_NM !== nst) return previous;
            const useDefaultPlate = setDefaultPlate && (current.NUMPLATE_GB ?? '') === plateBefore
                && !current.REQ_CAR_NO && !current.CAR_NO;
            return { ...previous, dsNewCar: { ...current, LOW_POLLUTION_KD: LOW_POLLUTION_KD ?? '', NST_SPEC_KEY: spec.NST_SPEC_KEY ?? '',
                ...(spec.NST_SPEC_KEY ? Object.fromEntries(['MADE_YY', 'GETIN_NO', 'CAR_CC', 'CAR_KD',
                    'CAR_KD_CD', 'FUEL_CD', 'FM_NM', 'COLOR_GB', 'SPMNNO'].map(key => [key, spec[key] ?? ''])) : {}),
                ...(useDefaultPlate ? { NUMPLATE_GB: isWCorporatePlateTarget(previous) ? 'FG' : basePlate } : {}) } };
        });
    };

    const control = (key, name, label = fieldLabels[name], options = {}) => {
        const fieldEditable = editable || (canEditSubmitted && (key === 'dsTaxReceipt'
            || (key === 'dsNewCar' && refundFields.includes(name))));
        const { group, readOnly = false, type = 'text', options: selectOptions, placeholder, disabled = false, textClass, className = '', inputWidth } = options;
        const needed = required.some(([record, fieldName]) => record === key && fieldName === name);
        const isAuto = isCashPurchase && key === 'dsNewCar' && cashCertificateFields.includes(name);
        const highlightPurchaseChoice = isChoosingPurchaseType && key === 'dsNewCar'
            && (name === 'TASK_CD' || (name === 'PROC_CD' && car.TASK_CD === 'LEASE'));
        const highlightRequired = !isChoosingPurchaseType && (isCashPurchase
            ? needed && !isAuto && !['NUMPLATE_GB', 'HOLE_YN', 'SEAL_YN'].includes(name)
            : leaseRequiredFields.includes(name) || (isUserLease && userLeaseRequiredFields.includes(name))
                || (key === 'dsOwnerInfo' && (isNormalLease ? normalLeaseContractorFields.includes(name) : name === 'DEBTOR_TEL_NO')));
        // 선택 전에는 다른 리스구분에서 남은 계약자 정보가 리스사 입력칸에 보이지 않게 한다.
        const value = isUserLease && key === 'dsOwnerInfo' && !car.BASE_BRANCH_ID ? '' : (data[key]?.[name] ?? '');
        const registration = ['REG_NO', 'DEBTOR_REG_NO'].includes(name);
        const business = ['BIZ_NO', 'DEBTOR_BIZ_NO'].includes(name) || (registration && (key === 'dsTaxReceipt'
            || data[key]?.[key === 'dsNewCar' ? 'REG_GB' : 'DEBTOR_GB'] === 'C'));
        const phone = ['MPHONE_NO', 'TEL_NO', 'DEBTOR_TEL_NO', 'PAY_HP_NO', 'PHONE_NO'].includes(name);
        // 환급계좌는 숫자만 입력하되 전화번호의 하이픈·길이 제한을 적용하지 않아 앞자리 0과 긴 계좌를 보존한다.
        const account = key === 'dsNewCar' && name === 'RETURN_NO';
        // 대표·공동소유자 비율은 입력·붙여넣기 모두 정수 숫자만 남긴다.
        const ratio = ['RATIO_NO', 'DEBTOR_RATIO'].includes(name);
        const numeric = registration || business || phone;
        // WB001 소유자 구분은 화면 표시명만 변경하고 공통코드·저장값은 그대로 유지한다.
        let filteredOptions = selectOptions;
        if (group === 'REGGB') {
            const representative = key === 'dsNewCar' && name === 'REG_GB';
            const labels = representative ? ownerTypeLabels : {
                R: isUserLease ? '개인(개인사업자)' : '개인(내국인)', F: isUserLease ? '외국인' : '개인(외국인)', B: '법인사업자'
            };
            filteredOptions = (selectOptions || codes.REGGB || [])
                .filter(row => representative ? labels[row.CODE_ID] || row.CODE_ID === value : !['사업자', '기타'].includes(row.CODE_NM))
                .map(row => ({ ...row, CODE_NM: labels[row.CODE_ID] || row.CODE_NM }));
        }
        const props = { name, 'aria-label': options.ariaLabel || label, 'data-record': key,
            value: business ? formatWBusinessNo(value) : registration ? gf.formatRegNo(String(value).replace(/\D/g, ''))
                : phone ? formatWPhoneNo(value) : ['PREREG_AMT', 'TOTAL_AMT', 'RT_AMT'].includes(name) ? Number(value || 0).toLocaleString()
                : ['BUY_AMT', 'STANDARD_AMT'].includes(name) && value !== '' ? Number(value).toLocaleString() : value,
            className: `erp-input ${highlightRequired ? 'w-required' : ''} ${isAuto ? 'w-auto' : ''} ${highlightPurchaseChoice ? 'w-purchase-choice' : ''} ${className}`,
            style: inputWidth ? { width: inputWidth, flex: `0 1 ${inputWidth}`, minWidth: 0 } : undefined,
            inputMode: numeric || account || ratio || name === 'FOM_NM' ? 'numeric' : undefined,
            onBlur: event => {
                if (registration && ownerGuideTarget(key)) showMinorGuide(key, event.target.value);
                if (editable && key === 'dsNewCar' && name === 'BUY_AMT' && plateGuide.current.amountEdited) {
                    plateGuide.current.amountEdited = false;
                    checkCorporatePlate(data);
                }
            },
            onKeyDown: numeric ? event => {
                const input = event.target;
                const start = input.selectionStart;
                if (input.readOnly || start !== input.selectionEnd) return;
                if (event.key === 'Backspace' && input.value[start - 1] === '-') input.setSelectionRange(start - 1, start - 1);
                if (event.key === 'Delete' && input.value[start] === '-') input.setSelectionRange(start + 1, start + 1);
            } : undefined,
            onChange: event => {
                let value = event.target.value;
                if (key === 'dsNewCar' && name === 'FOM_NM') {
                    changeNst(value);
                    return;
                }
                if (name === 'CARID_NO') value = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17);
                if (name === 'BUY_AMT' || account || ratio) value = value.replace(/[^0-9]/g, '');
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
                // 수동 금액은 입력 완료 시 검사한다. 구분 변경은 갱신된 state로 검사해 이전 값으로 판단하지 않는다.
                if (editable && value !== data[key]?.[name]) {
                    if (key === 'dsNewCar' && name === 'NUMPLATE_GB') {
                        plateGuide.current.selectionVersion++;
                        if (nstApplied.current) nstApplied.current.plateBefore = null;
                    }
                    if (key === 'dsNewCar' && name === 'BUY_AMT') plateGuide.current.amountEdited = true;
                    if ((key === 'dsNewCar' && ['REG_GB', 'TASK_CD', 'PROC_CD'].includes(name))
                        || (isNormalLease && key === 'dsOwnerInfo' && name === 'DEBTOR_GB')) plateGuide.current.pending = true;
                }
                update(key, name, value);
                // 비과세대상을 직접 바꿔 선택한 경우에만 한 번 안내한다. 조회·등급·대상자 변경으로는 호출하지 않는다.
                if (editable && key === 'dsNewCar' && name === 'NTAX_TRGET_CD' && value && value !== data[key][name]
                    && !NTAX_GUIDE_EXCLUDED_CODES.has(value)) {
                    gf.alert('[첨부서류] 버튼을 눌러 감면 서류를 첨부해 주세요.', '첨부서류 요청');
                }
                // 안내는 사용자의 입력 이벤트에서만 실행한다. setData 갱신 함수 안에서 팝업을 호출하지 않는다.
                if (ownerGuideTarget(key)) {
                    if (registration) ownerGuides.current[key] = { ...ownerGuides.current[key], pending: true };
                    if (['REG_GB', 'DEBTOR_GB'].includes(name) && value === 'F' && data[key][name] !== 'F') {
                        gf.alert('[첨부서류] 버튼을 눌러 외국인 등록증을 첨부해 주세요.', '첨부서류 요청');
                    }
                }
            } };
        if (textClass) return <span aria-label={label} className={`${textClass} ${isAuto ? 'w-auto' : ''}`}>{value}</span>;
        return group ? <CommonSelect {...props} codes={codes} groupId={group} options={filteredOptions} placeholder={placeholder} disabled={readOnly || disabled || !fieldEditable} />
            : <input {...props} autoComplete="off" type={phone ? 'tel' : type} readOnly={readOnly || disabled || !fieldEditable}
                maxLength={name === 'CARID_NO' ? 17 : business ? 12 : registration ? 14 : phone ? 13 : options.maxLength} />;
    };
    const field = (key, name, label = fieldLabels[name], options = {}) => {
        // span은 12칸 비율, labelWidth는 라벨, inputWidth는 입력칸의 너비다.
        const { span = 3, labelWidth = '100px', before, after, labelExtra } = options;
        return <ErpField key={`${key}.${name}.${label}`} label={label} labelExtra={labelExtra} span={span} labelWidth={null} style={{ '--erp-label-width': labelWidth }}>
            {before}{control(key, name, label, options)}{after}
        </ErpField>;
    };
    const addressFields = (key, prefix, label, ariaLabel = label) => {
        const names = prefix === 'OWNER' ? ['ADDRESS', 'ADDRESS_DT'] : prefix === 'BASE' ? ['BASE_ADDRESS', 'BASE_ADDRESS_DT']
            : prefix === 'CARP' ? ['CARP_ADDRESS', 'CARP_ADDRESS_DT'] : prefix === 'TAX' ? ['ADDR', 'ADDR_DT'] : ['DEBTOR_ADDR', 'DEBTOR_ADDR_DT'];
        const disabled = !editable || (prefix === 'JOINT' && !jointRequired) || (prefix === 'LEASE' && !car.BASE_BRANCH_ID);
        const sameAddressCheckbox = ['BASE', 'CARP', 'JOINT'].includes(prefix) && <input type="checkbox" style={{ margin: '0 5px' }}
                    aria-label={prefix === 'JOINT' ? `${label}를 사용본거지와 동일하게` : `${label}를 소유자주소와 동일하게`} disabled={disabled}
                    onChange={event => { if (event.target.checked) setData(previous => prefix === 'JOINT' ? { ...previous,
                        [key]: { ...previous[key], DEBTOR_ADDR: previous.dsNewCar.BASE_ADDRESS,
                            DEBTOR_ADDR_DT: previous.dsNewCar.BASE_ADDRESS_DT, DEBTOR_ROAD_CD: previous.dsNewCar.BASE_POST_NO }
                    } : { ...previous,
                        dsNewCar: { ...previous.dsNewCar, ...(prefix === 'BASE' ? {
                            BASE_ADDRESS: previous.dsNewCar.ADDRESS, BASE_ADDRESS_DT: previous.dsNewCar.ADDRESS_DT,
                            BASE_POST_NO: previous.dsNewCar.POST_NO, BASE_BUBJUNG_CD: previous.dsNewCar.BUBJUNG_CD,
                            RT_ACC_NO: previous.dsNewCar.RT_ACC_NM, ADDR_INFO2: previous.dsNewCar.ADDR_INFO
                        } : { CARP_ADDRESS: previous.dsNewCar.ADDRESS, CARP_ADDRESS_DT: previous.dsNewCar.ADDRESS_DT, CARP_POST_NO: previous.dsNewCar.POST_NO }) } }); }} />;
        return <div className="erp-row" key={`${key}.${prefix}`}>{field(key, names[0], label, {
            span: 12, readOnly: true, className: 'text-left', ariaLabel,
            // 사용본거지의 동일주소 선택은 PPT처럼 라벨 안에 배치한다.
            labelExtra: prefix === 'BASE' ? sameAddressCheckbox : undefined,
            before: prefix === 'BASE' ? <button type="button" className="w-field-help" aria-label="사용본거지 안내"
                onClick={() => gf.alert(baseAddressHelp, '사용본거지 안내')}>?</button> : sameAddressCheckbox,
            after: <>{control(key, names[1], `${ariaLabel} 상세`, { disabled, className: 'text-left' })}
                <button type="button" className="btn-erp sm light" disabled={disabled} onClick={() => setAddressTarget({ key, prefix })}>주소 검색</button>
            </>
        })}</div>;
    };
    const jointPanel = (key, index) => <ErpSection title={`공동 소유자 정보${index ? ' (2)' : ''}`} titleExtra={!index && <label className="tab-checkbox-label"><input type="checkbox" checked={secondOwner} disabled={!editable || !jointRequired} onChange={async event => {
        const checked = event.target.checked;
        if (!checked && !await gf.confirm('두 번째 공동소유자 정보를 지우시겠습니까?')) return;
        setSecondOwner(checked); if (!checked) setData(previous => ({ ...previous, dsOwnerInfo1: { ...initialOwnerInfo1 } }));
    }} /> 공동소유자 2명</label>} className="owner-panel owner-co-panel" key={key}>
        {/* PPT 6페이지: 공동소유자 지분·구분·이름 다음에 연락처·등록번호를 배치한다. */}
        {isCashPurchase ? <><div className="erp-row">
            {field(key, 'DEBTOR_RATIO', '공동소유자 비율(%)', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
            {field(key, 'DEBTOR_GB', '공동소유자 구분', { labelWidth: '125px', span: 4, group: 'REGGB', disabled: !jointRequired })}
            {field(key, 'DEBTOR_NM', index ? '공동소유자명(2)' : '공동소유자명', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
        </div><div className="erp-row">
            {field(key, 'DEBTOR_TEL_NO', '공동소유자 휴대폰번호', { labelWidth: '125px', span: 6, disabled: !jointRequired })}
            {field(key, 'DEBTOR_REG_NO', '공동소유자 등록번호', { labelWidth: '125px', span: 6, disabled: !jointRequired })}
        </div>
        {data[key].DEBTOR_GB === 'B' && <div className="erp-row">
            {field(key, 'DEBTOR_BIZ_NO', '사업자번호', { labelWidth: '125px', span: 12, disabled: !jointRequired })}
        </div>}</> : <>
        <div className="erp-row">
            {field(key, 'DEBTOR_NM', index ? '공동소유자명(2)' : '공동소유자명', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
            {field(key, 'DEBTOR_REG_NO', '공동소유자 등록번호', { labelWidth: '125px', span: 6, disabled: !jointRequired,
                before: control(key, 'DEBTOR_GB', '등록구분', {group: 'REGGB', inputWidth: '80px', disabled: !jointRequired }) })}
        </div><div className="erp-row">
            {field(key, 'DEBTOR_RATIO', '공동소유자 비율(%)', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
            {data[key].DEBTOR_GB === 'B' && field(key, 'DEBTOR_BIZ_NO', '사업자번호', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
            {field(key, 'DEBTOR_TEL_NO', '전화번호', { labelWidth: '125px', span: 4, disabled: !jointRequired })}
        </div></>}{addressFields(key, 'JOINT', '공동소유자 주소')}
    </ErpSection>;

    const plateFields = <>
        {field('dsNewCar', 'NUMPLATE_GB', '번호판 종류', { group: 'NUMGB', span: 6,
            before: <button type="button" className="w-field-help" aria-label="번호판 종류 안내"
                onClick={() => gf.alert(corporatePlateHelp, '번호판 종류 안내')}>?</button>,
            options: (codes.NUMGB || []).filter(row => ['F', '7', 'FG'].includes(row.CODE_ID)),
            after: <>{control('dsCarNoDetach', 'HOLE_YN', '천공 여부', { group: 'NHOLE', disabled: true })}
                {control('dsCarNoDetach', 'SEAL_YN', '봉인 여부', { group: 'NSEAL', disabled: true })}</> })}
        <ErpField span={2.5} labelWidth={null} label={SHOW_PLATE_SELECTION_BUTTON ?
            <button type="button" className="btn-erp sm dark" disabled={!canPickPlate} onClick={showNumber}>번호선택</button>
            : '차량번호'
        }>
            {control('dsNewCar', 'REQ_CAR_NO', '선택 차량번호', { readOnly: true })}
        </ErpField>
    </>;

    const leaseCompanySelect = <ErpField label="리스사 선택" span={4} labelWidth={null}>
        <select className="erp-input w-required" aria-label="리스사 선택" name="BASE_BRANCH_ID" data-record="dsNewCar"
            value={String(car.BASE_BRANCH_ID || '')} disabled={!editable} onChange={event => {
                const id = event.target.value;
                const company = leaseBases.find(row => String(row.BASE_ID) === id);
                if (!company) return;
                setData(previous => {
                    if (isUserLease) {
                        // 이용자명의에서는 대표소유자·사용본거지 대신 TR_OWNERINFO 첫 행에 리스사를 기록한다.
                        const car = { ...previous.dsNewCar, BASE_BRANCH_ID: id };
                        return { ...previous, dsNewCar: applyWOwnerDefaults(previous.dsNewCar, car, previous.dsOwnerInfo.DEBTOR_TEL_NO), dsOwnerInfo: {
                            ...previous.dsOwnerInfo, DEBTOR_GB: 'B', DEBTOR_NM: leaseCompanyName(company),
                            DEBTOR_REG_NO: company.ROAD_NM || '', DEBTOR_BIZ_NO: company.BIZ_NO || '',
                            DEBTOR_ADDR: company.ADDRESS || '', DEBTOR_ADDR_DT: company.ADDRESS_DT || '',
                            DEBTOR_ROAD_CD: company.POST_NO || '', DEBTOR_RATIO: '', DEBTOR_TEL_NO: ''
                        } };
                    }
                    const next = selectWLeaseCompany(previous.dsNewCar, leaseBases, id);
                    return { ...previous, dsNewCar: applyWOwnerDefaults(previous.dsNewCar, next) };
                });
            }}>
            <option value="" disabled>{isNormalLease && !car.BASE_BRANCH_ID && car.OWNER_NM ? car.OWNER_NM : '선택'}</option>
            {/* 기존 저장건의 리스사가 목록에 없어도 조회한 값을 표시한다. */}
            {!selectedLease && car.BASE_BRANCH_ID && <option value={car.BASE_BRANCH_ID}>
                {(isUserLease ? data.dsOwnerInfo.DEBTOR_NM : car.OWNER_NM) || '선택'}</option>}
            {leaseBases.filter(row => row.BASE_NM !== '직접입력' && (String(row.BASE_NM).includes('(본점)')
                || String(row.BASE_ID) === String(car.BASE_BRANCH_ID))).map(row => <option key={row.BASE_ID} value={row.BASE_ID}>
                    {leaseCompanyName(row)}
                </option>)}
        </select>
    </ErpField>;

    return <div className={`new-reg-container newcar-request-w newcar-request-wb001${isChoosingPurchaseType ? ' w-purchase-pending' : ''}${isNormalLease || isUserLease ? ' w-lease-layout' : ''}${isNormalLease ? ' w-normal-lease' : ''}${isCashPurchase ? ' w-cash-purchase' : ''}`} ref={formRef}>
        <div className="erp-toolbar"><div className="toolbar-left">
            <button type="button" className="btn-erp w-button w-button-sky" disabled={!canUploadCertificate}
                onClick={() => { if (checkCertificatePurchaseType()) fileRef.current?.click(); }}>제작증 업로드</button>
            <button type="button" className="btn-erp w-button" disabled={!editable} onClick={() => showEstimate()}>예상금액 계산</button>
            <button type="button" className="btn-erp w-button w-button-green" disabled>채권인쇄</button>
            <button type="button" className="btn-erp w-button w-button-green" disabled={busy || !isWb001ReceiptReady(service)}
                onClick={() => window.open(`/newcar/wb001-receipt/${encodeURIComponent(service.SERVICE_ID)}`, 'wb001PaymentReceipt',
                    'width=1000,height=1200,left=200,top=50,resizable=yes,scrollbars=yes')}>납부영수증</button>
            {branchOptions.CARP_SCAN_YN === 'Y' && <button type="button" className="btn-erp w-button w-button-green" disabled={busy} onClick={() => showPaper()}>등록증 확인</button>}
            <input ref={fileRef} type="file" accept={imageUploadEnabled ? "application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png" : "application/pdf,.pdf"} hidden onChange={selectPdf} aria-label={imageUploadEnabled ? '제작증 파일' : '제작증 PDF'} />
        </div><div className="toolbar-right">
            <button type="button" className="btn-erp w-button w-button-sky" disabled={!editable} onClick={() => save('REQUEST')}>신청</button>
            <button type="button" className="btn-erp w-button w-button-yellow"
                disabled={!editable && !canEditSubmitted}
                onClick={() => editable ? save() : saveSubmitted()}>저장</button>
            <button type="button" className="btn-erp w-button" disabled={busy} onClick={async () => { if (await gf.confirm('저장하지 않은 내용을 버리고 다시 조회하시겠습니까?')) load(service.SERVICE_ID); }}>새로고침</button>
            <button type="button" className="btn-erp w-button" disabled={busy} onClick={async () => {
                if (!await gf.confirm('작성 중인 내용을 초기화하시겠습니까?')) return;
                loadedKey.current = ':'; navigate(REQUEST_PATH, { replace: true, state: {} }); setTab('owner'); load();
            }}>초기화</button>
        </div></div>
        {busy && <p className="w-state" role="status">처리 중입니다.</p>}
        {message && modal !== 'tax' && <p className="w-message w-top-notice" role="alert">{message}</p>}
        {nstMessage && <p className="w-message w-top-notice" role="alert">{nstMessage}</p>}
            {/* PPT 6페이지: 기본정보 7개 항목 한 줄 + 반려사유 한 줄. 등록일자는 현황 그리드와 같은 JUDGE_DT를 표시한다. */}
            <ErpSection isHeader className="w-basic-info"><div className="erp-row w-basic-fields">
                {field('dsService', 'WORK_CD', '신청구분', { group: 'SGB', readOnly: true })}
                {field('dsCompanyInfo', 'COMPANY_NM', '회사명', { readOnly: true })}
                <ErpField label="전시장" labelWidth={null}>
                    <input className="erp-input" aria-label="전시장" value={selectedBranch?.BRANCH_NM || ''} readOnly />
                </ErpField>
                {field('dsService', 'MEMBER_NM', '담당SC', { readOnly: true })}
                {/* 조회용 날짜는 텍스트로 표시해 값이 없을 때 브라우저의 날짜 안내 문구가 나오지 않게 한다. */}
                {field('dsService', 'REQUEST_DT', '신청일자', { readOnly: true })}
                {field('dsService', 'JUDGE_DT', '등록일자', { readOnly: true })}
                {field('dsService', 'PROC_ST', '처리상태', { group: 'PR_ST', readOnly: true })}
            </div><div className="erp-row">
                {field('dsService', 'RETURN_TX', '반려사유', { span: 12, readOnly: true })}
            </div></ErpSection>
            <ErpSection title="자동차정보" className="w-vehicle-section">
                <div className="w-vehicle-top">
                    <div className="w-vehicle-registration">
                        <div className="erp-row">
                            {field('dsNewCar', 'TASK_CD', '구입 조건', { group: 'TASK', placeholder: '선택',
                                options: [{ CODE_ID: 'NORML', CODE_NM: '현금/할부' }, { CODE_ID: 'LEASE', CODE_NM: '리스' }] })}
                            {field('dsNewCar', 'PROC_CD', '리스구분', { group: 'NEWGB', placeholder: car.TASK_CD === 'LEASE' ? '선택' : car.PROC_CD ? '' : '해당 없음', disabled: car.TASK_CD !== 'LEASE',
                                options: car.TASK_CD === 'LEASE' ? [{ CODE_ID: 'I', CODE_NM: '일반' }, { CODE_ID: 'C', CODE_NM: '이용자명의' }]
                                    : [{ CODE_ID: 'I', CODE_NM: '해당 없음' }] })}
                            {field('dsNewCar', 'REGIST_DATE', '등록예정일자', { type: 'date' })}
                            {field('dsNewCar', 'FOM_NM', 'NST', { className: isChoosingPurchaseType ? '' : 'w-required', maxLength: 6,
                                before: <button type="button" className="w-field-help" aria-label="NST 안내"
                                    onClick={() => gf.alert(nstHelp, 'NST 안내')}>?</button>,
                                after: editable && /^\d{6}$/.test(car.FOM_NM || '') && <button type="button" className="btn-erp sm dark"
                                    onClick={() => lookupNst(car.FOM_NM, car.NUMPLATE_GB ?? '')}>제원조회</button> })}
                        </div>
                        <div className="erp-row">
                            {field('dsNewCar', 'BUY_AMT', '공급가액(VAT제외)', { span: 3, className: 'text-right' })}
                            {field('dsNewCar', 'STANDARD_AMT', '시가표준액', { span: 3, readOnly: true, className: 'text-right' })}
                            {field('dsNewCar', 'CAR_NM', '차명', { span: 6, readOnly: true })}
                        </div>
                        {car.NST_SPEC_KEY && <div className="erp-row">
                            {field('dsNewCar', 'MADE_YY', '연식', { span: 3, readOnly: true })}
                            {field('dsNewCar', 'GETIN_NO', '승차정원', { span: 3, readOnly: true })}
                            {field('dsNewCar', 'CAR_CC', '배기량(cc)', { span: 3, readOnly: true })}
                        </div>}
                        <div className="erp-row w-plate-row">
                            {plateFields}
                            {field('dsNewCar', 'CARID_NO', '차대번호', { span: 3.5 })}
                        </div>
                    </div>
                    <div className="w-vehicle-spec">
                        {/* 관청·차량제원 조회값의 데이터 연결과 조회 전용 상태는 유지한다. */}
                        <div className="erp-row">
                            {field('dsNewCar', 'FUEL_CD', '사용연료', { span: 4, group: 'FUEL', readOnly: true })}
                            {field('dsNewCar', 'LOW_POLLUTION_KD', '저공해발급 종류', { span: 4, readOnly: true })}
                            {field('dsNewCar', 'LOW_POLLUTION_NO', '저공해발급 번호', { span: 4, readOnly: true })}
                        </div><div className="erp-row">
                            {field('dsNewCar', 'FM_NM', '형식', { span: 4, textClass: 'value-black' })}
                            {field('dsNewCar', 'COLOR_GB', '원동기형식', { span: 4, textClass: 'value-black' })}
                            {field('dsNewCar', 'SPMNNO', '형식승인번호', { span: 4, textClass: 'value-black' })}
                        </div>
                    </div>
                </div>
            </ErpSection>
        <div className="tab-container">
            <div className="tab-header-list" role="tablist" aria-label="신규등록 정보">
                <div className="tab-button-group">
                    <button type="button" role="tab" aria-selected={tab === 'owner'} className={`tab-btn ${tab === 'owner' ? 'active' : ''}`} onClick={() => setTab('owner')}>등록정보</button>
                    <button type="button" role="tab" aria-selected={tab === 'payment'} className={`tab-btn ${tab === 'payment' ? 'active' : ''}`} onClick={() => setTab('payment')}>결제정보</button>
                </div>
            </div>
            <div className="tab-content">
            {tab === 'owner' ? <div role="tabpanel" aria-label="등록정보" className="owner-info-section"><div className="owner-split-layout">
                <ErpSection title="대표 소유자 정보" className="owner-panel owner-main-panel"
                    titleExtra={<strong className="w-owner-guide">외국인, 미성년자는 신청 전 증빙서류 필요!! (해당 시 증빙서류 첨부 : 등록번호 입력 후 우측 [첨부서류] 버튼 클릭)</strong>}>
                {isCashPurchase ? <>
                    <div className="erp-row">
                        {field('dsNewCar', 'RATIO_NO', '대표소유자 비율(%)', { span: 4 })}
                        {field('dsService', 'LINK_ID', '커미션 번호', { span: 4, maxLength: 10 })}
                        {field('dsNewCar', 'MPHONE_NO', '휴대폰번호', { span: 4 })}
                    </div>
                    <div className="erp-row w-cash-owner-registration">
                        {field('dsNewCar', 'OWNER_NM', '대표소유자명', { span: 3 })}
                        {field('dsNewCar', 'REG_GB', '구분', { span: 2.75, group: 'REGGB', ariaLabel: '대표소유자 구분' })}
                        {field('dsNewCar', 'REG_NO', '등록번호', { span: 3.25 })}
                        {car.REG_GB === 'B' && field('dsNewCar', 'BIZ_NO', '사업자번호', { span: 3 })}
                    </div>
                </> : isNormalLease ? <>
                <div className="erp-row">
                    {field('dsNewCar', 'RATIO_NO', '대표소유자 비율(%)', { span: 4, labelWidth: '125px', disabled: true })}
                    {field('dsNewCar', 'REG_GB', '대표소유자 구분', { span: 4, group: 'REGGB', disabled: true })}
                    {/* 커미션 번호는 기존 주문번호 필드에 저장한다. */}
                    {field('dsService', 'LINK_ID', '커미션 번호', { span: 4, maxLength: 10 })}
                </div><div className="erp-row">
                    {leaseCompanySelect}
                    {field('dsNewCar', 'MPHONE_NO', '리스 담당자 휴대폰번호', { span: 4 })}
                    {field('dsNewCar', 'TEL_NO', '전화번호', { span: 4 })}
                </div><div className="erp-row">
                    {field('dsNewCar', 'OWNER_NM', '리스사명', { span: 4, readOnly: true })}
                    {field('dsNewCar', 'REG_NO', '법인등록번호', { span: 4, readOnly: true })}
                    {field('dsNewCar', 'BIZ_NO', '사업자등록번호', { span: 4, readOnly: true })}
                </div></> : <>
                <div className="erp-row">
                    {field('dsNewCar', 'RATIO_NO', '대표소유자 비율(%)', { span: 4, labelWidth: '125px' })}
                    {field('dsNewCar', 'REG_GB', '대표소유자 구분', { span: 4, group: 'REGGB' })}
                    {field('dsService', 'LINK_ID', '커미션 번호', { span: 4, maxLength: 10 })}
                </div><div className="erp-row">
                    {/* 설계서의 두 소유자 구분은 기존 등록구분 한 값을 함께 표시한다. */}
                    {field('dsNewCar', 'REG_GB', '소유자 구분', { span: 4, group: 'REGGB' })}
                    {field('dsNewCar', 'MPHONE_NO', '휴대폰번호', { span: 4 })}
                    {field('dsNewCar', 'TEL_NO', '전화번호', { span: 4 })}
                </div><div className="erp-row">
                    {field('dsNewCar', 'OWNER_NM', '대표소유자명', { span: 4 })}
                    {field('dsNewCar', 'REG_NO', '등록번호', { span: 5 })}
                </div>
                {car.REG_GB === 'B' && <div className="erp-row">
                    {field('dsNewCar', 'BIZ_NO', '사업자번호', { span: 4 })}
                </div>}
                </>}
                {addressFields('dsNewCar', 'OWNER', '소유자주소')}{addressFields('dsNewCar', 'BASE', '사용본거지')}
                </ErpSection>
                {/* 일반 리스의 dsOwnerInfo는 계약자다. 공동소유자 UI만 숨기고 두 데이터셋의 저장값은 보존한다. */}
                {isNormalLease ? <ErpSection title="리스 계약자 정보" className="owner-panel w-lease-contractor-panel">
                    {/* 계약자는 기존 TR_OWNERINFO 데이터셋을 사용하며 리스사 정보와 분리한다. */}
                    <div className="erp-row">
                        {field('dsOwnerInfo', 'DEBTOR_NM', '리스 계약자명', { span: 4 })}
                        {field('dsOwnerInfo', 'DEBTOR_GB', '리스 계약자 구분', { span: 4, group: 'REGGB' })}
                        {field('dsOwnerInfo', 'DEBTOR_TEL_NO', '리스 계약자 연락처', { span: 4 })}
                    </div><div className="erp-row">
                        {field('dsOwnerInfo', 'DEBTOR_REG_NO', '리스 계약자 등록번호', { span: 4 })}
                        {data.dsOwnerInfo.DEBTOR_GB === 'B' && field('dsOwnerInfo', 'DEBTOR_BIZ_NO', '리스 계약자 사업자번호', { span: 4 })}
                    </div>
                </ErpSection> : isUserLease ? <ErpSection title="리스사 정보" className="owner-panel w-lease-contractor-panel">
                    <div className="erp-row">
                        {leaseCompanySelect}
                        {field('dsOwnerInfo', 'DEBTOR_TEL_NO', '리스 담당자 휴대폰번호', { span: 4, labelWidth: '135px', disabled: !car.BASE_BRANCH_ID })}
                        {field('dsNewCar', 'IMSIGV_DT', '리스 종료일', { span: 4, type: 'date' })}
                    </div>
                    <div className="erp-row">
                        {field('dsOwnerInfo', 'DEBTOR_NM', '리스사명', { span: 4, readOnly: true })}
                        {field('dsOwnerInfo', 'DEBTOR_REG_NO', '법인등록번호', { span: 4, readOnly: true })}
                        {field('dsOwnerInfo', 'DEBTOR_BIZ_NO', '사업자등록번호', { span: 4, readOnly: true })}
                    </div>
                    {addressFields('dsOwnerInfo', 'LEASE', '소유자주소', '리스사 주소')}
                    <div className="erp-row">
                        <ErpField label="사용본거지" span={12} labelWidth={null}>
                            {/* 리스사 주소는 기준정보로 표시하고 등록증에 들어갈 대표소유자 주소와 구분한다. */}
                            <input type="text" className="erp-input text-left" aria-label="리스사 사용본거지" value={selectedLeaseBase?.ADDRESS || ''} readOnly />
                            <input type="text" className="erp-input text-left" aria-label="리스사 사용본거지 상세" value={selectedLeaseBase?.ADDRESS_DT || ''} readOnly />
                        </ErpField>
                    </div>
                </ErpSection> : <div className="w-joint-panels">{jointPanel('dsOwnerInfo', 0)}
                    {secondOwner && jointPanel('dsOwnerInfo1', 1)}
                </div>}
            <ErpSection title="신규등록정보" className="owner-panel fixed-reg-info-section w-registration-panel" titleExtra={<>
                <button type="button" className="btn-erp sm w-button w-button-blue" disabled={busy} onClick={() => service.SERVICE_ID ? setModal('attach') : setMessage('저장 후 첨부서류를 등록할 수 있습니다.')}>첨부서류</button>
                <button type="button" className="btn-erp sm w-button w-button-blue" disabled={busy} onClick={() => { setMessage(''); setModal('tax'); }}>수수료 증빙</button>
            </>}><div className="erp-row">
                {field('dsNewCar', 'NTAX_TRGET_CD', '비과세대상', { span: 6, group: 'NTTCD', after: control('dsNewCar', 'NTAX_WHO', '비과세대상자', { group: 'NTWHO', disabled: car.NTAX_TRGET_CD === '00' }) })}
                {field('dsNewCar', 'NTAX_TRGET_GR_CD', '비과세대상등급', { span: 6, group: 'NTTGR', disabled: !gradeTargets.includes(car.NTAX_TRGET_CD),
                    options: (codes.NTTGR || []).filter(row => (EXEMPTION_GRADE_CODES_BY_TARGET[car.NTAX_TRGET_CD] || ['0']).includes(String(row.CODE_ID))) })}
            </div>
            {/* 한성 신규등록정보는 채권·카드납부, 결제자, 환급계좌 순서다. 비용은 결제정보에서 표시한다. */}
            <div className="erp-row">
                {field('dsNewCar', 'BOND_DC', '채권할인여부', { span: 6, group: 'BOND' })}
                <ErpField label="취득세카드납부" span={6} labelWidth={null}>
                    <label className="chk-label"><input type="checkbox" aria-label="취득세카드납부" name="CARD_YN" data-record="dsNewCar" checked={car.CARD_YN === 'Y'} disabled={!editable}
                        onChange={event => update('dsNewCar', 'CARD_YN', event.target.checked ? 'Y' : 'N')} />카드납부</label>
                    <label className="chk-label"><input type="checkbox" aria-label="카드납부확인" checked={car.CARD_PAY_YN === 'Y'} disabled />카드납부 확인</label>
                </ErpField>
            </div><div className="erp-row">
                {field('dsNewCar', 'PAY_NM', '결제자명', { span: 6 })}
                {field('dsNewCar', 'PAY_HP_NO', '결제자 연락처', { span: 6 })}
            </div>
            <div className="erp-row">
                {field('dsNewCar', 'RETURN_NM', '환급계좌 예금주', { span: 6 })}
                {field('dsNewCar', 'RETURN_NO', '환급계좌', { span: 6, before: control('dsNewCar', 'RT_BANK_CD', '환급은행', { inputWidth: '180px' , group: 'BANK' }) })}
            </div>
            </ErpSection>
            <ErpSection title="추가 정보" className="owner-panel fixed-reg-info-section w-additional-panel">
            {/* 한성 화면설계서 4페이지: 추가 정보의 메모 위에 등록증 이메일과 배송지를 함께 배치한다.
                기존 이메일 입력·도메인 선택·지우기 및 배송지 주소검색·동일주소 복사 동작을 유지한다. */}
            {/* 별도 데이터셋 없이 기존 단일 이메일은 첫 줄, 콤마 뒤 이메일은 두 번째 줄에 복원한다. */}
            {branchOptions.CARP_MAIL_YN === 'Y' && [0, 1].map(index => {
                const label = index === 0 ? '등록증 이메일' : '등록증 이메일 2';
                const pieces = ((car.CARP_MAIL || '').split(',')[index] || '').split('@');
                const selectedDomain = (codes.EMAIL || []).find(row => row.CODE_NM === pieces[1]);
                // WA001과 같은 EMAIL 공통코드를 사용하고 목록에 없는 기존 도메인은 직접입력으로 복원한다.
                const direct = directEmail[index] || !selectedDomain;
                return <div className="erp-row" key={index}>
                    <ErpField label={label} span={12} labelWidth={null} className="w-registration-email">
                        <input autoComplete="off" className="erp-input" name="CARP_MAIL" data-record="dsNewCar" aria-label={`${label} 아이디`} value={pieces[0]} readOnly={!canEditLimitedFields}
                            onChange={event => updateEmail(index, 0, event.target.value)} />
                        <span className="w-email-at">@</span><input autoComplete="off" className="erp-input w-email-domain" aria-label={`${label} 도메인`} value={pieces[1] || ''} readOnly={!canEditLimitedFields || !direct}
                            onChange={event => {
                                setDirectEmail(previous => previous.map((value, i) => i === index ? true : value));
                                updateEmail(index, 1, event.target.value);
                            }} />
                        <CommonSelect className="erp-input w-email-domain-select" aria-label={`${label} 도메인 선택`} groupId="EMAIL" codes={codes}
                            placeholder="" value={direct ? '__DIRECT_EMAIL__' : selectedDomain.CODE_ID} disabled={!canEditLimitedFields}
                            options={[...(codes.EMAIL || []), { CODE_ID: '__DIRECT_EMAIL__', CODE_NM: '직접입력' }]}
                            onChange={event => {
                                const useDirect = event.target.value === '__DIRECT_EMAIL__';
                                setDirectEmail(previous => previous.map((value, i) => i === index ? useDirect : value));
                                // CODE_ID는 선택에만 쓰고 기존 CARP_MAIL에는 실제 도메인(CODE_NM)을 저장한다.
                                if (!useDirect) updateEmail(index, 1, (codes.EMAIL || []).find(row => row.CODE_ID === event.target.value)?.CODE_NM || '');
                            }} />
                        <button type="button" className="btn-erp light" aria-label={`${label} 지우기`} disabled={!canEditLimitedFields} onClick={() => {
                            setDirectEmail(previous => previous.map((value, i) => i === index ? false : value));
                            updateEmail(index, null, '');
                        }}>지우기</button>
                    </ErpField>
                </div>;
            })}
            {/* 지점 설정으로 숨기더라도 기존 이메일·배송지 저장값은 삭제하거나 초기화하지 않는다. */}
            {branchOptions.CARP_POST_YN === 'Y' && addressFields('dsNewCar', 'CARP', '등록증 배송지')}
            <div className="erp-row">
                <ErpField label="메모" span={12} labelWidth={null}>
                    <textarea autoComplete="off" className="erp-input erp-textArea" aria-label="메모" name="MEMO_TX" data-record="dsNewCar" maxLength={2000} value={car.MEMO_TX || ''} readOnly={!editable} onChange={event => update('dsNewCar', 'MEMO_TX', event.target.value)} />
                </ErpField>
            </div>
            </ErpSection>
        </div>
    </div>
                : <div role="tabpanel" aria-label="결제정보" className="payment-info-section"><ErpSection title="결제 및 납부 정보" className="w-payment-summary"><div className="erp-row">
                    {/* 구입 조건과 무관하게 첫 줄은 결제정보 4칸, 다음 줄은 입금·등록·환급 비용을 표시한다. */}
                    {field('dsNewCar', 'PAY_NM', '결제자명', { span: 3 })}
                    {field('dsNewCar', 'PAY_HP_NO', '결제자 연락처', { span: 3 })}
                    {field('dsNewCar', 'VBANK_NO', `가상계좌${vbankName ? `(${vbankName})` : ''}`, { span: 3, readOnly: true })}
                    {field('dsNewCar', 'PAY_ST', '납부 상태', { span: 3, group: 'PAYST', readOnly: true })}
                </div><div className="erp-row">
                    {/* 입금 비용은 사전 계산액(PREREG_AMT), 등록 비용은 정산액(TOTAL_AMT), 환급 비용은 기존 RT_AMT를 표시한다. */}
                    {field('dsNewCar', 'PREREG_AMT', '입금 비용', { span: 4, readOnly: true, className: 'text-right', after: <span className="wonText">원</span> })}
                    {field('dsNewCar', 'TOTAL_AMT', '등록 비용', { span: 4, readOnly: true, className: 'text-right', after: <span className="wonText">원</span> })}
                    {field('dsNewCar', 'RT_AMT', '환급 비용', { span: 4, readOnly: true, className: 'text-right', after: <span className="wonText">원</span> })}
                </div><div className="erp-row mt-10"><div className="ag-theme-alpine" style={{ width: '100%', height: '286px' }}>
                    <AgGridReact theme="legacy" suppressMovableColumns suppressDragLeaveHidesColumns suppressColumnMoveAnimation suppressClickEdit
                        rowData={canEditW(service) && data.dsUserInfo.COMPANY_ID === 'WB001'
                            ? withWb001PlateFee(data.dsPaymentList, car.NUMPLATE_GB) : data.dsPaymentList} columnDefs={paymentColumns}
                        defaultColDef={{ sortable: true, resizable: true, suppressMovable: true, cellClass: 'ag-center-cell', editable: false }} />
                </div></div></ErpSection></div>}
        </div></div>
        {modal === 'nst' && nstChoices && <div className="w-modal-backdrop"><section
            className="w-modal w-certificate-modal" role="dialog" aria-modal="true" aria-labelledby="nst-title">
            <header className="w-certificate-header">
                <h3 id="nst-title">NST {nstChoices.nst} 차량제원 선택</h3>
                <strong>총 {nstChoices.options.length}건</strong>
                <p>차량과 일치하는 제원 한 건을 선택해 주세요. 서로 다른 값은 색으로 표시됩니다. 저장 시 선택 내역이 메모에 남습니다.</p>
            </header>
            <div className="w-certificate-body">
                {nstChoices.options.map((row, index) => <section key={row.NST_SPEC_KEY}
                    className="w-certificate-card" style={{ borderColor: pickedSpec === row.NST_SPEC_KEY ? '#32669f' : undefined }}>
                    <h4><label><input type="radio" name="nst-spec" checked={pickedSpec === row.NST_SPEC_KEY}
                        onChange={() => setPickedSpec(row.NST_SPEC_KEY)} /> {index + 1}. {row.CAR_NM}</label></h4>
                    <dl className="w-certificate-fields">
                        {Object.entries(nstFields).map(([key, label]) => {
                            if (!nstChoices.options.some(item => item[key] != null && item[key] !== '')) return null;
                            const differs = nstChoices.options.some(item => item[key] !== row[key]);
                            return <div key={key} className={`w-certificate-field ${differs ? 'is-changed' : ''}`}>
                                <dt>{label}</dt><dd className="w-certificate-value">{previewValue(key, row[key], codes)}</dd>
                            </div>;
                        })}
                    </dl>
                </section>)}
            </div>
            <footer className="w-bottom-actions w-certificate-footer">
                <button type="button" className="btn-erp" disabled={!pickedSpec} onClick={() => {
                    applyNst(nstChoices.options.find(row => row.NST_SPEC_KEY === pickedSpec), nstChoices);
                    setMessage(''); setModal('');
                }}>확인</button>
                <button type="button" className="btn-erp light" onClick={() => {
                    if (!car.NST_SPEC_KEY) setNstMessage('제원조회에서 차량제원을 선택해 주세요.');
                    setModal('');
                }}>취소</button>
            </footer>
        </section></div>}
        {modal === 'manualCertificate' && preview && <div className="w-modal-backdrop"><form
            className="w-modal w-certificate-modal w-tax-modal" role="dialog" aria-modal="true"
            aria-labelledby="w-manual-title" autoComplete="off" onSubmit={submitManual}>
            <header className="w-certificate-header"><h3 id="w-manual-title">제작증 수동입력</h3>
                <span className="w-certificate-file">{preview.file.name}</span>
                <p>자동으로 읽지 못했습니다. 단독 소유 제작증의 내용을 직접 입력해 주세요. 공동 소유는 담당자에게 문의해 주세요.</p>
            </header>
            <div className="w-certificate-body">{manualFields.map(([key, label, type = 'text', pattern]) => {
                const value = preview.manual?.[key] || '';
                return <label key={key} className="w-tax-field"><span>{label}</span>
                    <input className="erp-input" name={key} type={type} pattern={pattern} required maxLength={500}
                        placeholder={key === 'supplyAmount' ? '숫자만 입력' : key === 'ownerRegNo' ? '숫자 13자리' : ''}
                        defaultValue={type === 'date' ? value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : value} />
                </label>;
            })}</div>
            <footer className="w-bottom-actions w-certificate-footer">
                <button type="submit" className="btn-erp">비교하기</button>
                <button type="button" className="btn-erp light" onClick={() => { setPreview(null); setModal(''); }}>취소</button>
            </footer>
        </form></div>}
        {modal === 'pdf' && preview && <div className="w-modal-backdrop"><section
            className={`w-modal w-certificate-modal ${compareCertificate ? 'w-certificate-compare-modal' : ''}`}
            role="dialog" aria-modal="true" aria-labelledby="w-pdf-title" aria-describedby="w-pdf-description">
            <header className="w-certificate-header"><div><span className="w-certificate-eyebrow">제작증 업로드</span>
                <h3 id="w-pdf-title">제작증 반영 내용 확인</h3></div><span className="w-certificate-file" title={preview.file.name}>{preview.file.name}</span>
                <p id="w-pdf-description">{submittedCertificate ? '현재 입력값과 제작증 값을 비교해 주세요. 반영을 누르면 제작증 정보가 저장됩니다.'
                    : '현재 입력값과 제작증 값을 비교해 주세요. 실제 저장은 저장·신청 버튼을 누를 때 진행됩니다.'}</p>
            </header>
            <div className={`w-certificate-body ${compareCertificate ? 'w-certificate-compare' : ''}`}>{[
                { title: '차량 정보', record: 'dsNewCar', names: certificateVehicleFields, className: 'w-certificate-vehicle' },
                { title: '대표 소유자', record: 'dsNewCar', names: certificateOwnerFields },
                ...['dsOwnerInfo', 'dsOwnerInfo1'].map((record, index) => ({ title: `공동 소유자${index ? ' 2' : ''}`, record, names: certificateJointFields })),
                { title: '차량제원 · 추가정보', record: 'dsNewCar', names: Object.keys(preview.values.dsNewCar || {}).filter(name =>
                    !certificateVehicleFields.includes(name) && !certificateOwnerFields.includes(name)
                    && !['BUBJUNG_CD', 'ADDR_INFO'].includes(name)), details: true }
            ].map(group => {
                const fieldsToApply = preview.values[group.record] || {};
                const names = group.names.filter(name => Object.prototype.hasOwnProperty.call(fieldsToApply, name)
                    || (compareCertificate && !submittedCertificate && group.record === 'dsNewCar' && certificateReviewFields.includes(name)));
                if (!names.length) return null;
                if (compareCertificate && !group.details) return <section key={group.title} className="w-certificate-card" aria-label={group.title}>
                    <h4>{group.title}</h4>
                    <div className="w-certificate-pair w-certificate-pair-heading"><span>현재 입력값</span><span>제작증 값</span></div>
                    <dl className="w-certificate-pairs">{names.map(name => {
                        const label = certificateLabels[name] || fieldLabels[name] || name;
                        const current = data[group.record][name];
                        const incoming = fieldsToApply[name];
                        const before = certificateCompareValue(name, current);
                        const after = certificateCompareValue(name, incoming);
                        const differs = differences.some(item => item.record === group.record && item.name === name);
                        const fillsBlank = !before && after && !(submittedCertificate && name === 'BUY_AMT');
                        return <div key={name} className="w-certificate-comparison-row">
                            <dt>{label}</dt>
                            <dd className="w-certificate-pair">
                                <div className="w-certificate-field"><span className="w-certificate-value">{previewValue(name, current, codes)}</span></div>
                                <div className={`w-certificate-field ${differs ? 'is-different' : fillsBlank ? 'is-changed' : ''}`}>
                                    {name === 'REGIST_DATE' && <span className="w-certificate-previous">최초양도연월일(제작증)</span>}
                                    <span className="w-certificate-value">{previewValue(name, incoming, codes)}</span>
                                    {fillsBlank && <span className="w-certificate-previous">새로 입력</span>}
                                    {differs && <span className="w-certificate-difference">{name === 'BUY_AMT' ? '기존 공급가액 유지' : '기존 값과 다름'}</span>}
                                </div>
                            </dd>
                        </div>;
                    })}</dl>
                </section>;
                const fields = <dl className="w-certificate-fields">{names.map(name => {
                    const value = preview.values[group.record][name];
                    const previous = data[group.record][name];
                    const changed = String(previous ?? '') !== String(value ?? '');
                    const hasPrevious = previous !== '' && previous !== undefined && previous !== null;
                    return <div key={name} className={`w-certificate-field ${changed ? 'is-changed' : ''} ${['CAR_NM', 'ADDRESS', 'BASE_ADDRESS', 'DEBTOR_ADDR'].includes(name) ? 'is-wide' : ''}`}>
                        <dt>{certificateLabels[name] || fieldLabels[name] || name}</dt><dd>
                            <span className={`w-certificate-value ${name === 'CARID_NO' ? 'is-vin' : ''}`}>{previewValue(name, value, codes)}</span>
                            {changed && hasPrevious && <span className="w-certificate-previous">기존 {previewValue(name, previous, codes)}</span>}
                        </dd></div>;
                })}</dl>;
                return group.details ? <details key={group.title} className="w-certificate-specs"><summary>{group.title}<span>{names.length}개 항목</span></summary>{fields}</details>
                    : <section key={group.title} className={`w-certificate-card ${group.className || ''}`} aria-label={group.title}><h4>{group.title}</h4>{fields}</section>;
            })}</div>
            <footer className="w-bottom-actions w-certificate-footer"><span>{vinMismatch ? '차대번호가 다릅니다. 차량과 제작증을 확인해 주세요.'
                : '기존 차대번호와 공급가액은 변경되지 않습니다.'}</span>
                {preview.manual && <button type="button" className="btn-erp light" disabled={busy}
                    onClick={() => setModal('manualCertificate')}>수정</button>}
                <button type="button" className="btn-erp" disabled={busy || Boolean(vinMismatch)} onClick={async () => {
                if (differences.length) {
                    const labels = differences.map(item => item.label).join(', ');
                    const keepAmount = differences.some(item => item.name === 'BUY_AMT') ? '기존 공급가액은 유지됩니다.\n' : '';
                    if (!await gf.confirm(`${labels} 항목이 기존 값과 다릅니다.\n${keepAmount}${submittedCertificate ? '저장' : '반영'}하시겠습니까?`)) return;
                }
                if (submittedCertificate) { await saveSubmittedCertificate(preview); return; }
                // 제작증의 대표소유자 변경도 결제정보에만 반영하고 환급계좌 예금주는 유지한다.
                // 추출·미리보기 단계에서는 안내하지 않고 사용자가 반영한 뒤 최종 금액·소유자 구분으로 검사한다.
                plateGuide.current.pending = true;
                plateGuide.current.amountEdited = false;
                setData(previous => {
                    // 차대번호와 공급가액은 기존 값이 없을 때만 채운다.
                    const changes = Object.fromEntries(Object.entries(preview.values).map(([record, fields]) => {
                        const accepted = { ...fields };
                        if (record === 'dsNewCar') {
                            if (certificateCompareValue('CARID_NO', previous.dsNewCar.CARID_NO)) delete accepted.CARID_NO;
                            if (certificateCompareValue('BUY_AMT', previous.dsNewCar.BUY_AMT)) delete accepted.BUY_AMT;
                        }
                        return [record, { ...previous[record], ...accepted }];
                    }));
                    const next = { ...previous, ...changes };
                    return { ...next, dsNewCar: applyWOwnerDefaults(previous.dsNewCar, next.dsNewCar) };
                });
                if (preview.values.dsOwnerInfo1) setSecondOwner(true);
                setCertificate({ file: preview.file, manual: preview.manual }); setPreview(null); setModal('');
                setConfirmedEstimate(null);
                setMessage(`제작증을 화면에 반영했습니다. 저장·신청 시 입력정보만 저장되며 원본 PDF는 보관하지 않습니다.${preview.values.dsOwnerInfo ? ' 대표·공동소유자 비율은 직접 입력해 주세요.' : ''}`);
                if (preview.values.dsOwnerInfo) {
                    setTab('owner');
                    await gf.alert('대표소유자 비율을 입력해 주세요.');
                    focusError({ key: 'dsNewCar', name: 'RATIO_NO', message: '대표소유자 비율을 입력해 주세요.' });
                }
            }}>반영</button><button type="button" className="btn-erp light" disabled={busy} onClick={() => { setPreview(null); setModal(''); }}>취소</button></footer>
        </section></div>}
        {modal === 'requestComplete' && <div className="w-modal-backdrop"><section className="w-modal w-request-complete"
            role="dialog" aria-modal="true" aria-labelledby="w-request-complete-title">
            <h3 id="w-request-complete-title">신청이 완료되었습니다.</h3>
            <p>등록 전 아래 사항이 모두 완료되어야 차량 등록이 가능합니다.</p>
            <ul>
                {!car.MADE_DT && <li className="w-certificate-reminder">제작증 업로드</li>}
                {!car.REQ_CAR_NO && <li>번호 선택 (고객)</li>}
                <li>등록비용 입금 (고객)</li>
                <li>보험 가입 (고객)</li>
            </ul>
            <button type="button" className="btn-erp" autoFocus onClick={() => setModal('')}>확인</button>
        </section></div>}
        {modal === 'estimate' && estimatePreview && <div className="w-modal-backdrop"><section className="w-modal" role="dialog" aria-modal="true" aria-labelledby="w-estimate-title">
            <h3 id="w-estimate-title">예상금액 확인</h3><p>{estimatePreview.requestOnConfirm
                ? '금액을 확인하면 이 결제정보로 신청합니다.' : '확인하면 화면에 반영되며, 저장·신청 시 결제정보에 저장됩니다.'}</p>
            <p>사용본거지: {estimatePreview.car.BASE_ADDRESS} / 차량: {estimatePreview.car.CAR_NM || '-'}{estimatePreview.car.VH_TY_CD === '3' ? ' (다목적)' : ''}</p>
            <p>취득세 감면: {formatAmount(estimatePreview.acqReductionAmt)}원 / {estimatePreview.exemptionReason || '감면 없음'}</p>
            <p>공채: {estimatePreview.bondReliefReason} / 매입기준금액 {formatAmount(estimatePreview.bondBaseAmt)}원</p>
            <table className="w-payments"><thead><tr><th>항목</th><th>예상금액</th></tr></thead><tbody>
                {estimatePreview.updatedPaymentList.map(row => <tr key={row.PAY_KD}><th>{payLabels[row.PAY_KD] || row.PAY_KD}</th><td>{formatAmount(row.PAY_AMT)}원</td></tr>)}
            </tbody><tfoot><tr><th>총 입금액{estimatePreview.isCardPay ? ' (취득세 카드납부 제외)' : ''}</th><td>{formatAmount(estimatePreview.totalAmt)}원</td></tr></tfoot></table>
            <div className="w-bottom-actions"><button type="button" className="btn-erp" onClick={confirmEstimate}>
                {estimatePreview.requestOnConfirm ? '확인 후 신청' : '확인'}
            </button><button type="button" className="btn-erp light" onClick={() => { setEstimatePreview(null); setModal(''); }}>취소</button></div>
        </section></div>}
        {modal === 'tax' && <div className="w-modal-backdrop"><section className="w-modal w-certificate-modal w-tax-modal" role="dialog" aria-modal="true" aria-labelledby="w-tax-title" aria-describedby="w-tax-description">
            <header className="w-certificate-header">
                <div><span className="w-certificate-eyebrow">증빙 정보</span><h3 id="w-tax-title">세금계산서/현금영수증 정보</h3></div>
                <p id="w-tax-description">입력한 정보는 신청 화면에서 저장·신청할 때 함께 저장됩니다.</p>
                {message && <p className="w-message" role="alert">{message}</p>}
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
                            <button type="button" className="btn-erp light" disabled={!canEditLimitedFields} onClick={() => setAddressTarget({ key: 'dsTaxReceipt', prefix: 'TAX' })}>주소 검색</button>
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
        {/* 공용 문자 팝업이 넘긴 토큰도 W 저장으로 반영한 뒤 성공 여부를 반환한다. */}
        {modal === 'attach' && <WaNewcarAttachModal open dsService={service} dsNewCar={car} dsOwnerInfo={data.dsOwnerInfo} dsCarNoDetach={detach}
            readOnly={!canEditW(service)}
            dsUserInfo={data.dsUserInfo} setDsCarNoDetach={updater => setData(previous => ({ ...previous, dsCarNoDetach: typeof updater === 'function' ? updater(previous.dsCarNoDetach) : updater }))}
            saveProcess={(_event, _status, _a, _b, _c, _silent, nextDetach) => save('SAVE', { ...data, dsCarNoDetach: nextDetach })}
            onClose={() => setModal('')} />}
        {platePopup && <Wb001PlateModal initial={platePopup} serviceId={service.SERVICE_ID}
            phone={isNormalLease ? data.dsOwnerInfo.DEBTOR_TEL_NO : car.MPHONE_NO}
            onClose={() => setPlatePopup(null)} onSelect={async result => {
                setPlatePopup(null);
                if (result.submitted) await load(service.SERVICE_ID);
                else update('dsNewCar', 'REQ_CAR_NO', result.number);
                setMessage('차량번호가 선택되었습니다.');
            }} />}
        {modal === 'paper' && <div className="w-modal-backdrop"><section className="w-modal" role="dialog" aria-modal="true" aria-labelledby="w-paper-title">
            <div className="w-bottom-actions">
                <h3 id="w-paper-title">등록증 확인</h3>
                <button type="button" className="btn-erp light" disabled={busy} onClick={() => showPaper(true)}>
                    {busy ? 'TIF 변환 중…' : 'TIF 저장'}
                </button>
                <button type="button" className="btn-erp light" onClick={() => {
                    const viewer = paperFrame.current?.contentWindow;
                    if (!viewer) return gf.alert('등록증 미리보기를 불러오는 중입니다. 잠시 후 다시 시도해 주세요.');
                    viewer.focus();
                    viewer.print();
                }}>인쇄</button>
                <button type="button" className="btn-erp light" onClick={() => { setModal(''); setPaperUrl(''); }}>닫기</button>
            </div>
            <iframe ref={paperFrame} className="w-paper" title="자동차 등록증 PDF" src={paperUrl} />
        </section></div>}
        <AddressSearchModal isOpen={Boolean(addressTarget)} onClose={() => setAddressTarget(null)} onSelect={selectAddress} />
    </div>;
};

export default NewcarRequest_W;

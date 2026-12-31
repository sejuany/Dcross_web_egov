import { initialDsService, initialDsNewCar, initialOwnerInfo, initialOwnerInfo1, initialDsCarNoDetach } from './newcarInitial';
import axios from 'axios';
import { selectBranchRegistrationOptions } from '../../utils/branchRegistrationOptions';
import { buildCarSpecPatch, resolveBondSearchCriteria } from '../../wa/pages/newcar/newcarCarSpec';
import { AUTO_APPLY_EXEMPTION_TARGET_CODES, EXEMPTION_GRADE_CODES_BY_TARGET, calculateNewcarEstimate, resolveBondPreExemption } from '../../wa/pages/newcar/newcarAmountCalculator';

export const emptyTaxReceipt = {
    GUBUN: '', ETC1: 'N', REG_NO: '', NAME: '', COMPANY_NM: '', PHONE_NO: '',
    ADDR: '', ADDR_DT: '', POST_NO: '', BUSINESS_TYPE: '', INDUSTRY_TYPE: '', MAIL1: '', MAIL2: ''
};
export const gradeTargets = Object.keys(EXEMPTION_GRADE_CODES_BY_TARGET).filter(code => !AUTO_APPLY_EXEMPTION_TARGET_CODES.has(code));
export const exemptionWGrade = (target, current) => {
    if (AUTO_APPLY_EXEMPTION_TARGET_CODES.has(target)) return 'D';
    if (!target || target === '00') return '0';
    return (EXEMPTION_GRADE_CODES_BY_TARGET[target] || []).includes(current) ? current : '';
};
// 일반/이용자명의 리스는 계산 기준이 다르므로 구분 변경 시 기존 계산 확인을 재사용하지 않는다.
export const estimateWInputs = car => Object.fromEntries([
    'TASK_CD', 'PROC_CD', 'CARID_NO', 'CAR_NM', 'BASE_ADDRESS', 'BUY_AMT', 'NTAX_TRGET_CD', 'NTAX_TRGET_GR_CD',
    'NTAX_WHO', 'BOND_DC', 'CARD_YN', 'NUMPLATE_GB', 'ECO_YN', 'FOM_NM', 'MADE_YY', 'GETIN_NO', 'NST_SPEC_KEY'
].map(name => [name, String(car[name] ?? '').trim()]));

// 기존 Dcross 번호 조회와 동일한 기준: 일반 리스는 명의자인 리스사가 아닌 계약자의 법인 여부를 본다.
export const isWCorporatePlateTarget = ({ dsNewCar: car = {}, dsOwnerInfo: owner = {} }) => {
    const registrationGb = car.TASK_CD === 'LEASE' && car.PROC_CD === 'I' ? owner.DEBTOR_GB : car.REG_GB;
    return registrationGb === 'B' && Number(car.BUY_AMT) >= 80000000;
};

// 관청이 실제 취득세를 부과하면 ACQ 행에 전자납부번호(VBANK_NO)가 들어온다.
// 예상 계산도 PAY_AMT를 채우므로 금액의 존재만으로 부과 여부를 판단하지 않는다.
export const hasWActualCharge = (payments = []) => payments.some(row => row.PAY_KD === 'ACQ' && String(row.VBANK_NO ?? '').trim());

// 한성 번호판대는 필름·전기·법인필름에 동일하게 적용한다.
export const withWb001PlateFee = (payments = [], plateType) => {
    if (!['F', '7', 'FG'].includes(plateType) || hasWActualCharge(payments)) return payments;
    const row = payments.find(item => item.PAY_KD === 'TNUM');
    if (row?.PAY_ST === 'Y' || String(row?.PAY_DT ?? '').trim()) return payments;
    const fee = { PAY_KD: 'TNUM', PAY_OP: 'Y', PAY_ST: 'N', ...row, PRE_PAY_AMT: 38400, PAY_AMT: 38400 };
    return row ? payments.map(item => item === row ? fee : item) : [...payments, fee];
};

export const loadWCarSpec = async car => {
    if (!/^\d{6}$/.test(car.FOM_NM ?? '')) throw new Error('NST는 숫자 6자리로 입력해 주세요.');
    const response = await axios.get('/api/newcar/w/nst-spec', { params: {
        nst: car.FOM_NM, forEstimate: true, specKey: car.NST_SPEC_KEY || ''
    } });
    const spec = response.data?.data;
    if (!response.data?.success || !spec) throw new Error(response.data?.message || '차량제원을 찾을 수 없습니다.');
    return { ...buildCarSpecPatch({ BUY_AMT: car.BUY_AMT }, { ...spec, HEIGHT: spec.CARHEIGHT }),
        MADE_DT: car.MADE_DT || '', FOM_NM: spec.FOM_NM ?? '',
        VH_TY_CD: String(spec.MULTI_PURPOSE_YN).toUpperCase() === 'Y' ? '3' : '',
        COLOR_GB: spec.COLOR_GB ?? car.COLOR_GB, SPMNNO: spec.SPMNNO ?? car.SPMNNO,
        LOW_POLLUTION_YN: spec.LOW_POLLUTION_YN ?? car.LOW_POLLUTION_YN };
};

export const calculateWEstimate = async (data, codes) => {
    const car = data.dsNewCar;
    if (!car.BASE_ADDRESS?.trim()) throw new Error('사용본거지 주소를 입력해 주세요.');
    if (!(Number(car.BUY_AMT) > 0)) throw new Error('공급가액을 입력해 주세요.');
    if (!car.BOND_DC) throw new Error('채권할인여부를 선택해 주세요.');
    if (!car.NTAX_TRGET_CD || (gradeTargets.includes(car.NTAX_TRGET_CD) && !car.NTAX_TRGET_GR_CD)
        || (gradeTargets.includes(car.NTAX_TRGET_CD) && car.NTAX_TRGET_GR_CD === '0')) throw new Error('비과세대상과 등급을 선택해 주세요.');
    const [spec, taxResponse] = await Promise.all([loadWCarSpec(car), axios.get('/api/newcar/tax-info')]);
    if (!taxResponse.data?.success || !taxResponse.data?.data) throw new Error('신규등록 세율정보를 찾을 수 없습니다.');
    const newCar = { ...car, ...spec, TM_TAX_INFO: taxResponse.data.data };
    const criteria = resolveBondSearchCriteria(newCar);
    const exemption = resolveBondPreExemption(newCar, codes);
    const bond = exemption.exempt ? { BOND_RATE: 0, AREA: criteria.area, BOND_GB: 'N', FULL_EXEMPT_YN: 'Y' }
        : (await axios.get('/api/newcar/bond-rate', { params: { baseAddress: criteria.area, carGb: criteria.carGb, baseValue: criteria.baseValue } })).data?.data;
    if (bond?.BOND_RATE === undefined || bond?.BOND_RATE === null) throw new Error('공채 매입률을 찾을 수 없습니다.');
    Object.assign(newCar, { BOND_RATE: bond.BOND_RATE, BOND_AREA: bond.AREA, BOND_GB: bond.BOND_GB,
        BOND_FULL_EXEMPT_YN: bond.FULL_EXEMPT_YN || 'N', BOND_SEARCH_CAR_GB: criteria.carGb, BOND_SEARCH_BASE_VALUE: criteria.baseValue });
    // 한성은 기존 ECO_YN 대신 세율정보의 HYB_OK와 차량제원의 원동기형식으로 취득세 감면을 확인한다.
    const enginePatterns = newCar.TM_TAX_INFO.HYBRID_OK_PATTERNS ?? newCar.TM_TAX_INFO.HYB_OK ?? '';
    const result = calculateNewcarEstimate({ dsNewCar: { ...newCar, ECO_YN: undefined },
        dsService: data.dsService, dsBranchList: data.dsBranchList,
        dsPaymentList: withWb001PlateFee(data.dsPaymentList, car.NUMPLATE_GB), dsWorkCp: data.dsWorkCp, codes,
        waGovtId: data.dsService?.GOVT_ID,
        applyEcoAcquisition: Boolean(String(enginePatterns).trim()) });
    if (result.missingRequirements.length) throw new Error(`계산 기준정보를 확인해 주세요: ${result.missingRequirements.map(value =>
        ({ 'TM_TAX rates': '유효 세율', 'bond purchase rate': '공채 매입률', 'TUSE/SBOND discount rate': '공채 할인율' }[value] || value.replace(/\([^)]*\)/g, ''))).join(', ')}`);
    // 제원 차명은 계산에만 사용하고 화면과 저장 검증에는 기존 차명을 유지한다.
    const estimatedCar = { ...newCar, CAR_NM: car.CAR_NM ?? '' };
    return { ...result, car: estimatedCar, inputs: estimateWInputs({ ...estimatedCar, FOM_NM: car.FOM_NM }) };
};
export const fieldLabels = {
    TASK_CD: '업무구분', CARID_NO: '차대번호', REGIST_DATE: '등록예정일자', NUMPLATE_GB: '번호판지정 요구사항',
    HOLE_YN: '천공 여부', SEAL_YN: '봉인 여부', BUY_AMT: '공급가액', LINK_ID: '주문번호', CUSTOMER_NM: '계약자명',
    REG_GB: '등록구분', REG_NO: '등록번호', BIZ_NO: '사업자번호', OWNER_NM: '대표소유자명', RATIO_NO: '대표소유자 비율',
    MPHONE_NO: '휴대폰번호', ADDRESS: '소유자주소', BASE_ADDRESS: '사용본거지', NTAX_TRGET_CD: '비과세대상',
    BASE_BRANCH_ID: '리스사', IMSIGV_DT: '리스 종료일',
    NTAX_TRGET_GR_CD: '비과세대상등급', NTAX_WHO: '비과세대상자', CARD_YN: '취득세카드납부', BOND_DC: '채권할인여부',
    PAY_NM: '결제자명', PAY_HP_NO: '결제자 휴대폰번호', RT_BANK_CD: '환급은행', RETURN_NO: '환급계좌', RETURN_NM: '환급계좌예금주',
    CARP_ADDRESS: '등록증 배송지', DEBTOR_GB: '공동소유자 등록구분', DEBTOR_NM: '공동소유자명', DEBTOR_TEL_NO: '공동소유자 전화번호',
    DEBTOR_REG_NO: '공동소유자 등록번호', DEBTOR_BIZ_NO: '공동소유자 사업자번호', DEBTOR_RATIO: '공동소유자비율',
    ADDRESS_DT: '소유자 상세주소', POST_NO: '소유자 우편번호', DEBTOR_ADDR: '공동소유자 주소',
    DEBTOR_ADDR_DT: '공동소유자 상세주소', DEBTOR_ROAD_CD: '공동소유자 우편번호',
    MADE_YY: '연식', CAR_CC: '배기량', GETIN_NO: '승차정원', CAR_KD: '차종', CAR_CD: '차량구분', CAR_KD_CD: '차종코드',
    FM_NM: '형식', FOM_NM: '제원형식', FUEL_CD: '사용연료', COLOR_GB: '원동기형식', SPMNNO: '형식승인번호',
    LENGTH: '길이', WIDTH: '너비', HEIGHT: '높이', MAX_CAP: '최대적재량', TOTAL_CAP: '총중량',
    CAR_US_KD: '차체형태', MULTI_PURPOSE_YN: '다목적 여부', VH_TY_CD: '차체구분', ECO_YN: '친환경 여부',
    VHCTY_ASORT_CODE: '차종구분', LOW_POLLUTION_YN: '저공해차 여부'
};
const digits = value => String(value ?? '').replace(/\D/g, '');
export const formatWPhoneNo = value => {
    const number = digits(value);
    const prefix = number.startsWith('02') ? 2 : 3;
    const middle = number.length > prefix + 7 ? 4 : 3;
    return [number.slice(0, prefix), number.slice(prefix, prefix + middle), number.slice(prefix + middle)].filter(Boolean).join('-');
};
export const formatWBusinessNo = value => {
    const number = digits(value);
    return [number.slice(0, 3), number.slice(3, 5), number.slice(5)].filter(Boolean).join('-');
};
const blank = value => value === null || value === undefined || String(value).trim() === '';
// 현금/할부는 대표소유자, 일반 리스는 리스사명·리스 담당자 휴대폰으로 결제정보만 채운다.
// 자동입력값만 갱신하여 별도로 입력한 결제정보는 보존한다.
export const applyWOwnerDefaults = (previous, next, previousLeasePhone = '', nextLeasePhone = '') => {
    if (next.TASK_CD === 'LEASE' && next.PROC_CD === 'C') {
        const paymentPhone = digits(previous.PAY_HP_NO);
        // 이용자명의는 리스사 연락처를 쓴다. 기존 대표소유자 번호가 들어 있으면 새 기본값으로 교체한다.
        if (digits(previousLeasePhone) !== digits(nextLeasePhone)
            && (!paymentPhone || paymentPhone === digits(previousLeasePhone) || paymentPhone === digits(previous.MPHONE_NO))) {
            return { ...next, PAY_HP_NO: nextLeasePhone };
        }
        return next;
    }
    if (!['NORML', 'LEASE'].includes(next.TASK_CD) || next.PROC_CD !== 'I') return next;
    // 계약자 연락처와 환급계좌 예금주는 자동입력 대상이 아니다.
    const changedOwner = previous.TASK_CD !== next.TASK_CD || previous.PROC_CD !== next.PROC_CD || previous.OWNER_NM !== next.OWNER_NM;
    const result = { ...next };
    for (const [source, target] of [['OWNER_NM', 'PAY_NM'], ['MPHONE_NO', 'PAY_HP_NO']]) {
        const oldValue = previous[source];
        const newValue = next[source];
        const sameAsOwner = source === 'MPHONE_NO' ? digits(previous[target]) === digits(oldValue) : previous[target] === oldValue;
        if ((changedOwner || oldValue !== newValue) && (blank(previous[target]) || sameAsOwner)) {
            result[target] = newValue ?? '';
        }
    }
    return result;
};

export const leaseCompanyName = row => String(row.BASE_NM || '').replace(/주식회사/g, '').replace(/\(.*?\)/g, '').trim();

// 리스사 사용본거지는 같은 회사의 지역점을 우선하고, 없으면 본점 주소를 사용한다.
export const leaseCompanyBase = (bases, owner) => {
    if (!owner) return undefined;
    const company = leaseCompanyName(owner);
    const sameCompany = bases.filter(row => String(row.BASE_NM || '').includes(company));
    return sameCompany.find(row => !String(row.BASE_NM).includes('(본점)'))
        || sameCompany.find(row => String(row.BASE_NM).includes('(본점)')) || owner;
};

// 기존 리스 화면(useAddressHandler)의 TM_COMPANY_BASE 연결 규칙을 WB001에도 적용한다.
// ROAD_NM=법인등록번호, ROAD_CD=주소코드라는 기존 데이터 의미를 유지한다. 계약자 데이터는 건드리지 않는다.
export const selectWLeaseCompany = (car, bases, baseId) => {
    const owner = bases.find(row => String(row.BASE_ID) === String(baseId));
    if (!owner || owner.BASE_NM === '직접입력') return car;
    const company = leaseCompanyName(owner);
    const base = leaseCompanyBase(bases, owner);
    const next = { ...car, BASE_BRANCH_ID: owner.BASE_ID, REG_GB: 'B', OWNER_NM: company,
        REG_NO: owner.ROAD_NM || '', BIZ_NO: owner.BIZ_NO || '' };
    // 선택한 리스사의 식별·주소 코드를 함께 반영하여 이전 선택값이 섞이지 않게 한다.
    for (const [source, target] of [['ADDRESS', 'ADDRESS'], ['ADDRESS_DT', 'ADDRESS_DT'], ['POST_NO', 'POST_NO'],
        ['BUBJUNG_CD', 'BUBJUNG_CD'], ['ROAD_CD', 'RT_ACC_NM'], ['ADDR_INFO', 'ADDR_INFO']]) {
        next[target] = owner[source] || '';
    }
    for (const [source, target] of [['ADDRESS', 'BASE_ADDRESS'], ['ADDRESS_DT', 'BASE_ADDRESS_DT'], ['POST_NO', 'BASE_POST_NO'],
        ['BUBJUNG_CD', 'BASE_BUBJUNG_CD'], ['ROAD_CD', 'RT_ACC_NO'], ['ADDR_INFO', 'ADDR_INFO2']]) {
        next[target] = base[source] || '';
    }
    return next;
};
const date = value => {
    const text = String(value || '');
    return /^\d{8}$/.test(text) ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}` : text.slice(0, 10);
};
export const canEditW = (service = {}) =>
    ['INPUT', 'SAV', 'C_REQ', 'C_SAV', 'I_REQ', 'I_SAV', 'W_REQ', 'RET', 'DEL'].includes(service.PROC_ST)
    && (!service.JUDGE_ST || ['RET', 'DEL'].includes(service.PROC_ST));

const beforeReviewStates = ['P_REQ', 'PBEND', 'PREND', 'P_END'];
export const isBeforeWReview = ({ PROC_ST: proc, JUDGE_ST: judge } = {}) =>
    beforeReviewStates.includes(proc) && (!judge || beforeReviewStates.includes(judge));

const submittedEditStates = [...beforeReviewStates, 'S_WAIT', 'REQ', 'S_REQ'];
export const canEditSubmittedW = ({ PROC_ST: proc, JUDGE_ST: judge } = {}) =>
    submittedEditStates.includes(proc) && (!judge || submittedEditStates.includes(judge));

export const normalizeWData = (data = {}) => {
    const normalizeOwner = (defaults, owner = {}) => ({ ...defaults, ...owner,
        DEBTOR_REG_NO: owner.DEBTOR_REG_NO ?? owner.REG_NO ?? '',
        DEBTOR_BIZ_NO: owner.DEBTOR_BIZ_NO ?? owner.BIZ_NO ?? '',
        DEBTOR_TEL_NO: owner.DEBTOR_TEL_NO ?? owner.DSIGN_HP_NO ?? '' });
    return {
        ...data,
        dsService: { ...initialDsService, ...data.dsService, REQUEST_DT: date(data.dsService?.REQUEST_DT), JUDGE_DT: date(data.dsService?.JUDGE_DT) },
        dsNewCar: { ...initialDsNewCar, REG_GB: '', FUEL_CD: '', NUMPLATE_GB: '', CARP_MAIL: '',
            LOW_POLLUTION_YN: '', LOW_POLLUTION_KD: '', LOW_POLLUTION_NO: '', ...data.dsNewCar,
            ECO_YN: data.dsNewCar?.ECO_YN === 'Y' ? 'Y' : 'N',
            ...(AUTO_APPLY_EXEMPTION_TARGET_CODES.has(String(data.dsNewCar?.NTAX_TRGET_CD)) ? { NTAX_TRGET_GR_CD: 'D' } : {}),
            MADE_DT: date(data.dsNewCar?.MADE_DT), REGIST_DATE: date(data.dsNewCar?.REGIST_DATE), IMSIGV_DT: date(data.dsNewCar?.IMSIGV_DT) },
        dsOwnerInfo: normalizeOwner(initialOwnerInfo, data.dsOwnerInfo),
        dsOwnerInfo1: normalizeOwner(initialOwnerInfo1, data.dsOwnerInfo1),
        dsCarNoDetach: { ...initialDsCarNoDetach, HOLE_YN: '02', SEAL_YN: '02', ...data.dsCarNoDetach },
        dsTaxReceipt: { ...emptyTaxReceipt, ...data.dsTaxReceipt },
        dsPaymentList: data.dsPaymentList || [],
        dsCompanyInfo: data.dsCompanyInfo || {}, dsUserInfo: data.dsUserInfo || {}
    };
};

export const requiredWFields = data => {
    const n = data.dsNewCar || {};
    const normalLease = n.TASK_CD === 'LEASE' && n.PROC_CD === 'I';
    const fields = [
        ...['FOM_NM', 'TASK_CD', 'CARID_NO', 'REGIST_DATE', 'NUMPLATE_GB', 'BUY_AMT', 'REG_GB',
            'RATIO_NO', 'MPHONE_NO', 'BASE_ADDRESS', 'NTAX_TRGET_CD', 'CARD_YN', 'BOND_DC',
            'PAY_NM', 'PAY_HP_NO', 'RT_BANK_CD', 'RETURN_NO', 'RETURN_NM'].map(name => ['dsNewCar', name]),
        ['dsService', 'LINK_ID'], ['dsCarNoDetach', 'HOLE_YN'], ['dsCarNoDetach', 'SEAL_YN']
    ];
    // 화면에서 숨긴 배송지는 신청 필수값에서 제외한다. 공용 조회 함수에는 검증 정책을 넣지 않는다.
    const branchOptions = selectBranchRegistrationOptions(data.dsBranchList,
        data.dsService?.COMPANY_ID || data.dsUserInfo?.COMPANY_ID, data.dsService?.BRANCH_ID || data.dsUserInfo?.BRANCH_ID);
    if (branchOptions.CARP_POST_YN === 'Y') fields.push(['dsNewCar', 'CARP_ADDRESS']);
    if (normalLease) ['BASE_BRANCH_ID', 'OWNER_NM', 'REG_NO', 'ADDRESS'].forEach(name => fields.push(['dsNewCar', name]));
    else fields.push(['dsNewCar', 'OWNER_NM']);
    if (n.REG_GB === 'B' && !(n.TASK_CD === 'LEASE' && n.PROC_CD === 'C')) fields.push(['dsNewCar', 'BIZ_NO']);
    if (gradeTargets.includes(n.NTAX_TRGET_CD)) fields.push(['dsNewCar', 'NTAX_TRGET_GR_CD']);
    if (n.NTAX_TRGET_CD && n.NTAX_TRGET_CD !== '00') fields.push(['dsNewCar', 'NTAX_WHO']);
    if (normalLease) {
        // 일반 리스의 첫 소유자 행은 지분자가 아닌 계약자이며 지분율은 신청 필수값이 아니다.
        ['DEBTOR_GB', 'DEBTOR_NM', 'DEBTOR_REG_NO', 'DEBTOR_TEL_NO'].forEach(name => fields.push(['dsOwnerInfo', name]));
    } else if (n.TASK_CD === 'LEASE' && n.PROC_CD === 'C') {
        fields.push(['dsNewCar', 'BASE_BRANCH_ID'], ['dsNewCar', 'IMSIGV_DT'], ['dsOwnerInfo', 'DEBTOR_TEL_NO']);
    } else if (Number(n.RATIO_NO) < 100) {
        ['dsOwnerInfo', 'dsOwnerInfo1'].forEach((key, index) => {
            const owner = data[key] || {};
            if (index === 0 || Number(owner.DEBTOR_RATIO) > 0 || owner.DEBTOR_NM) {
                ['DEBTOR_GB', 'DEBTOR_NM', 'DEBTOR_TEL_NO', 'DEBTOR_REG_NO', 'DEBTOR_RATIO'].forEach(name => fields.push([key, name]));
                if (owner.DEBTOR_GB === 'B') fields.push([key, 'DEBTOR_BIZ_NO']);
            }
        });
    }
    return fields;
};

export const validateW = (data, action = 'SAVE') => {
    const n = data.dsNewCar || {};
    const normalLease = n.TASK_CD === 'LEASE' && n.PROC_CD === 'I';
    const userLease = n.TASK_CD === 'LEASE' && n.PROC_CD === 'C';
    const isLease = normalLease || userLease;
    const label = (key, name) => normalLease && key === 'dsNewCar' && name === 'MPHONE_NO' ? '리스 담당자 휴대폰번호'
        : normalLease && key === 'dsOwnerInfo'
        ? ({ DEBTOR_GB: '등록구분', DEBTOR_NM: '계약자명', DEBTOR_REG_NO: '등록번호',
            DEBTOR_BIZ_NO: '사업자번호', DEBTOR_TEL_NO: '휴대폰번호' }[name] || fieldLabels[name])
        : userLease && key === 'dsOwnerInfo' && name === 'DEBTOR_TEL_NO' ? '리스 담당자 휴대폰번호' : fieldLabels[name];
    const error = (key, name, message) => ({ key, name, message });
    // 리스 계약자와 이용자명의 리스사는 지분 합산 대상이 아니다.
    const totalRatio = Number(n.RATIO_NO || 0) + (isLease ? 0
        : Number(data.dsOwnerInfo?.DEBTOR_RATIO || 0) + Number(data.dsOwnerInfo1?.DEBTOR_RATIO || 0));
    if (totalRatio > 100) return error('dsNewCar', 'RATIO_NO', '소유자 비율 합계는 100%를 초과할 수 없습니다.');
    // WB001 최초 저장은 커미션 번호와 등록예정일자를 확인한다. 차대번호는 신청 시 확인한다.
    if (action === 'SAVE' && blank(data.dsService?.LINK_ID)) return error('dsService', 'LINK_ID', '커미션 번호를 입력해 주세요.');
    const registrationDate = n.REGIST_DATE || '';
    const validRegistrationDate = /^\d{4}-\d{2}-\d{2}$/.test(registrationDate) && !Number.isNaN(Date.parse(registrationDate))
        && new Date(registrationDate).toISOString().slice(0, 10) === registrationDate;
    if (action === 'SAVE' && blank(data.dsService?.SERVICE_ID) && !validRegistrationDate) {
        return error('dsNewCar', 'REGIST_DATE', blank(registrationDate) ? '등록예정일자를 입력해 주세요.' : '등록예정일자를 확인해 주세요.');
    }
    if (action === 'REQUEST' && !/^[A-Z0-9]{17}$/.test(n.CARID_NO || '')) return error('dsNewCar', 'CARID_NO', '차대번호 17자리를 확인해 주세요.');
    const email = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    // WB001은 구입 조건과 무관하게 최대 두 주소를 콤마로 저장한다. 빈 첫 자리는 이메일 2의 위치를 뜻한다.
    // 기존 서버의 전체 50자 제한을 유지하고, 세금계산서 이메일 검증은 아래 단일 주소 규칙을 그대로 사용한다.
    const registrationMail = String(n.CARP_MAIL || '');
    const registrationEmails = registrationMail.split(',');
    if (registrationMail.length > 50) return error('dsNewCar', 'CARP_MAIL', '등록증 이메일은 구분자 포함 50자 이내로 입력해 주세요.');
    if (registrationEmails.length > 2 || (registrationMail && !registrationEmails.some(value => value))
        || registrationEmails.some(value => value && !email(value))) return error('dsNewCar', 'CARP_MAIL', '등록증 이메일 주소를 확인해 주세요.');
    if (action !== 'REQUEST') return null;
    for (const [key, name] of requiredWFields(data)) {
        const value = data[key]?.[name];
        // 기존에 저장한 NST도 실제 신청 시에는 공란과 6자리 형식을 함께 검사한다.
        if (name === 'FOM_NM' && !/^[0-9]{6}$/.test(value ?? '')) return error(key, name, 'NST는 숫자 6자리로 입력해 주세요.');
        if (blank(value)) return error(key, name, name === 'BASE_BRANCH_ID' ? '리스사를 선택해 주세요.' : `${label(key, name)}를(을) 입력해 주세요.`);
    }
    // 공란을 허용하는 번호도 값이 입력되면 기존 자릿수 검사를 적용한다.
    if (!normalLease && !blank(n.REG_NO) && digits(n.REG_NO).length !== (n.REG_GB === 'C' ? 10 : 13)) {
        return error('dsNewCar', 'REG_NO', '등록번호 자릿수를 확인해 주세요.');
    }
    if (normalLease && data.dsOwnerInfo?.DEBTOR_GB === 'B' && !blank(data.dsOwnerInfo.DEBTOR_BIZ_NO)
        && digits(data.dsOwnerInfo.DEBTOR_BIZ_NO).length !== 10) {
        return error('dsOwnerInfo', 'DEBTOR_BIZ_NO', '사업자번호 10자리를 확인해 주세요.');
    }
    if (userLease && n.REG_GB === 'B' && !blank(n.BIZ_NO) && digits(n.BIZ_NO).length !== 10) {
        return error('dsNewCar', 'BIZ_NO', '사업자번호 10자리를 확인해 주세요.');
    }
    if (!(Number(n.BUY_AMT) > 0)) return error('dsNewCar', 'BUY_AMT', '공급가액은 0보다 커야 합니다.');
    if (!validRegistrationDate) return error('dsNewCar', 'REGIST_DATE', '등록예정일자를 확인해 주세요.');
    if (!['Y', 'N'].includes(n.CARD_YN)) return error('dsNewCar', 'CARD_YN', '취득세 카드납부 여부를 확인해 주세요.');
    const activeOwners = isLease ? [] : [data.dsOwnerInfo, data.dsOwnerInfo1].filter(o => o && (Number(o.DEBTOR_RATIO) > 0 || o.DEBTOR_NM));
    const ratio = Number(n.RATIO_NO);
    if (!(ratio > 0 && ratio <= 100) || activeOwners.some(o => !(Number(o.DEBTOR_RATIO) > 0))
        || ratio + activeOwners.reduce((sum, o) => sum + Number(o.DEBTOR_RATIO), 0) !== 100) {
        return error('dsNewCar', 'RATIO_NO', '대표·공동소유자 비율의 합계는 100%이어야 합니다.');
    }
    for (const [key, name] of requiredWFields(data)) {
        const value = data[key]?.[name];
        if (name.endsWith('REG_NO')) {
            const gb = data[key][key === 'dsNewCar' ? 'REG_GB' : 'DEBTOR_GB'];
            if (digits(value).length !== (gb === 'C' ? 10 : 13)) return error(key, name, `${label(key, name)} 자릿수를 확인해 주세요.`);
        }
        if (name.endsWith('BIZ_NO') && digits(value).length !== 10) return error(key, name, `${label(key, name)} 10자리를 확인해 주세요.`);
        if (['MPHONE_NO', 'PAY_HP_NO', 'DEBTOR_TEL_NO'].includes(name) && !/^\d{9,11}$/.test(digits(value))) return error(key, name, `${label(key, name)}를 확인해 주세요.`);
    }
    if (gradeTargets.includes(n.NTAX_TRGET_CD) && n.NTAX_TRGET_GR_CD === '0') return error('dsNewCar', 'NTAX_TRGET_GR_CD', '비과세대상등급을 선택해 주세요.');
    const t = data.dsTaxReceipt || {};
    if (t.GUBUN === 'TAX') {
        for (const [name, label] of Object.entries({ REG_NO: '사업자번호', COMPANY_NM: '상호명', NAME: '대표자명', ADDR: '주소', BUSINESS_TYPE: '업태', INDUSTRY_TYPE: '업종', MAIL1: '이메일' })) {
            if (blank(t[name])) return error('dsTaxReceipt', name, `세금계산서 ${label}를 입력해 주세요.`);
        }
        if (digits(t.REG_NO).length !== 10) return error('dsTaxReceipt', 'REG_NO', '세금계산서 사업자번호 10자리를 확인해 주세요.');
        if (!email(t.MAIL1.trim())) return error('dsTaxReceipt', 'MAIL1', '세금계산서 이메일을 확인해 주세요.');
        if (!blank(t.MAIL2) && !email(t.MAIL2.trim())) return error('dsTaxReceipt', 'MAIL2', '세금계산서 추가 이메일을 확인해 주세요.');
    } else if (t.GUBUN === 'CASH') {
        if (!blank(t.REG_NO)) {
            if (digits(t.REG_NO).length !== 10) return error('dsTaxReceipt', 'REG_NO', '현금영수증 사업자번호 10자리를 확인해 주세요.');
        } else if (!/^\d{9,11}$/.test(digits(t.PHONE_NO))) {
            return error('dsTaxReceipt', 'PHONE_NO', '현금영수증 휴대폰번호 또는 사업자번호를 확인해 주세요.');
        }
    } else return error('dsTaxReceipt', 'GUBUN', '수수료 증빙 종류를 선택해 주세요.');
    return null;
};

export const pdfWChanges = (current, extracted, { compareVin = false } = {}) => {
    if (extracted.rawText !== undefined && !String(extracted.rawText || '').trim()) {
        throw new Error('이 PDF에는 추출할 수 있는 텍스트가 없습니다. 텍스트가 포함된 원본 PDF로 다시 업로드해 주세요.');
    }
    const vin = String(extracted.carIdNo || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{17}$/.test(vin)) throw new Error('제작증에서 유효한 차대번호를 찾지 못했습니다.');
    if (!compareVin && current.CARID_NO && current.CARID_NO !== vin) throw new Error('현재 신청과 제작증의 차대번호가 다릅니다.');
    const owners = extracted.owners || [];
    if (owners.length > 3) throw new Error('소유자가 3명을 초과하는 제작증은 담당자에게 확인해 주세요.');
    const owner = owners[0] || {};
    const normalLease = current.TASK_CD === 'LEASE' && current.PROC_CD === 'I';
    // 일반 리스는 선택한 리스사 주소를 유지한다.
    const values = {
        CARID_NO: vin, CAR_NM: extracted.carName, BUY_AMT: digits(extracted.supplyAmount), OWNER_NM: owner.name || extracted.ownerName,
        REG_NO: digits(owner.regNo || extracted.ownerRegNo),
        ...(!normalLease ? { ADDRESS: owner.address || extracted.ownerAddress,
            ADDRESS_DT: owner.addressDetail, POST_NO: owner.postNo } : {}),
        MADE_DT: date(extracted.manufactureDate), REGIST_DATE: date(extracted.firstTransferDate)
    };
    const changes = { dsNewCar: Object.fromEntries(Object.entries(values).filter(([key, value]) => !blank(value))) };
    if (current.TASK_CD === 'NORML' && current.PROC_CD === 'I'
        && changes.dsNewCar.ADDRESS && changes.dsNewCar.ADDRESS !== current.ADDRESS) {
        // 새 제작증 주소에 기존 주소의 상세주소나 검색 코드가 따라가지 않게 한다.
        changes.dsNewCar.ADDRESS_DT ??= '';
        changes.dsNewCar.POST_NO ??= '';
        changes.dsNewCar.BUBJUNG_CD = '';
        changes.dsNewCar.ADDR_INFO = '';
    }
    if (owners.length > 1) {
        Object.assign(changes.dsNewCar, { REG_GB: 'R', RATIO_NO: '0' });
        owners.slice(1).forEach((joint, index) => {
            changes[index ? 'dsOwnerInfo1' : 'dsOwnerInfo'] = {
                DEBTOR_GB: 'R', DEBTOR_NM: joint.name || '', DEBTOR_REG_NO: digits(joint.regNo), DEBTOR_RATIO: '0',
                DEBTOR_ADDR: joint.address || '', DEBTOR_ADDR_DT: joint.addressDetail || '', DEBTOR_ROAD_CD: joint.postNo || ''
            };
        });
    }
    return changes;
};

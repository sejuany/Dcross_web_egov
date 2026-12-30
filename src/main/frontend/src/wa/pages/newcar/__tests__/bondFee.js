import axios from 'axios';
import { calculateNewcarEstimate, calculateWBondFee, resolveBondPurchase } from '../newcarAmountCalculator';
import { calculateSupplyAmountRow } from '../WaSupplyAmountModal';
import { calculateWEstimate as wb001 } from '../../../../components/newcar/newcarRequestW';
import { calculateWEstimate as wb002 } from '../../../../components/newcar/newcarRequestWB002';
import { initialDsService, initialDsNewCar, serviceMap, newCarMap } from '../../../../components/newcar/newcarInitial';
import { mapData } from '../../../../utils/utils';

jest.mock('axios', () => ({ get: jest.fn() }));

const dsService = { COMPANY_ID: 'WA001', BRANCH_ID: '01' };
const dsNewCar = {
    CAR_NM: 'Polestar 3 Dual Motor', CAR_CC: 2000, FOM_NM: '123456', BUY_AMT: 5000000, NTAX_TRGET_CD: '00',
    BASE_ADDRESS: '서울특별시 중구', BOND_RATE: 0.2, BOND_DC: 'SELL', BOND_DISCOUNT_RATE: 0.1
};
const branch = { ...dsService, ADDRESS: '서울 강남구' };
const dsBranchList = [
    { ...branch, COMPANY_ID: 'OTHER', ADDRESS: '부산광역시' },
    { ...branch, BRANCH_ID: '02', ADDRESS: '경기도 수원시' },
    branch
];

test.each([
    ['서울', '서울특별시', 600], ['서울특별시', '경기', 3600],
    ['경기도', '인천광역시', 600], ['경기', '경상남도', 600],
    ['부산광역시', '부산', 600], ['부산시', '서울시', 3600],
    ['서울', '대전광역시', 0], ['경기', '세종특별자치시', 0],
    ['대전', '서울', 3600], ['세종특별시', '경기', 3600],
    ['광주광역시', '전라북도', 600]
])('전시장 %s, 사용본거지 %s', (address, base, expected) => {
    expect(calculateWBondFee(1000000, base, dsService, [{ ...branch, ADDRESS: address }])).toBe(expected);
});

test.each(['BUY', 'SELL'])('%s 원금 기준으로 BFEE와 합계 반영', BOND_DC => {
    const car = { ...dsNewCar, BOND_DC, BOND_RATE: 1004999 };
    const same = calculateNewcarEstimate({ dsNewCar: car, dsService, dsBranchList });
    const other = calculateNewcarEstimate({ dsNewCar: car, dsService: { ...dsService, BRANCH_ID: '02' }, dsBranchList });
    expect(same.bondFee).toBe(600);
    expect(other.bondBaseAmt).toBe(1005000);
    expect(other.bond).toBe(BOND_DC === 'BUY' ? 1005000 : 100500);
    expect(other.updatedPaymentList.find(row => row.PAY_KD === 'BFEE')).toMatchObject({ PRE_PAY_AMT: 3615, PAY_AMT: 3615 });
    expect(other.totalAmt - same.totalAmt).toBe(3015);
});

test('면제와 연계 제외는 지점 조회 없이 처리하고 대전 채권은 유지', () => {
    const estimate = values => calculateNewcarEstimate({ dsService, dsNewCar: { ...dsNewCar, ...values } });
    expect(estimate({ NTAX_TRGET_CD: '01' })).toMatchObject({ bondBaseAmt: 0, bondFee: 0 });
    expect(estimate({ BASE_ADDRESS: '대전광역시 서구' })).toMatchObject({ bondBaseAmt: 1000000, bondFee: 0 });
});

test('일반 신규등록 상세의 지점과 배기량을 사용해 소형 승용차 면제를 적용한다', () => {
    const service = mapData(initialDsService, dsService, serviceMap);
    const car = mapData(initialDsNewCar, { ...dsNewCar, CAR_CC: 1500, FUEL_CD: 'a' }, newCarMap);
    expect(service.BRANCH_ID).toBe('01');
    const { bondBaseAmt } = resolveBondPurchase(car, {}, 1000000);
    expect(calculateWBondFee(bondBaseAmt, car.BASE_ADDRESS, service, dsBranchList)).toBe(0);
});

test('완납된 BFEE의 금액이 달라지면 중단한다', () => {
    const dsPaymentList = [{ PAY_KD: 'BFEE', PAY_ST: 'Y', PAY_AMT: 600, PRE_PAY_AMT: 600 }];
    const data = { dsService, dsNewCar, dsPaymentList, dsBranchList };
    expect(calculateNewcarEstimate(data).bondFee).toBe(600);
    expect(() => calculateNewcarEstimate({ ...data, dsService: { ...dsService, BRANCH_ID: '02' } })).toThrow('납부 완료');
});

test('지점 누락, 잘못된 주소와 타사 지점을 농협으로 간주하지 않는다', () => {
    expect(() => calculateNewcarEstimate({ dsNewCar, dsService, dsBranchList: dsBranchList.slice(0, 2) })).toThrow('전시장');
    expect(() => calculateWBondFee(1000000, '경기', dsService, [{ ...branch, ADDRESS: '미등록' }])).toThrow('전시장');
    expect(() => calculateWBondFee(1000000, '', dsService, dsBranchList)).toThrow('사용본거지');
    expect(calculateNewcarEstimate({ dsNewCar, dsService: { COMPANY_ID: 'AW001' } }).bondFee).toBe(3000);
});

const mockApi = () => axios.get.mockImplementation(async url => {
    const data = {
        '/api/newcar/detail/TEST': { dsNewCar, dsService, dsBranchList },
        '/api/newcar/car-spec': { CAR_CC: 2000 },
        '/api/newcar/w/nst-spec': { CAR_CC: 2000 },
        '/api/newcar/tax-info': {},
        '/api/newcar/bond-rate': { AREA: '서울특별시', BOND_RATE: 0.2 }
    }[url];
    if (!data) throw new Error(url);
    return { data: { success: true, data } };
});

test.each([['WB001', wb001], ['WB002', wb002]])('%s 신규 신청 지점으로 계산', async (COMPANY_ID, calculate) => {
    mockApi();
    const result = await calculate({
        dsNewCar, dsService: { ...dsService, COMPANY_ID }, dsBranchList: [{ ...branch, COMPANY_ID }]
    }, {});
    expect(result.bondFee).toBe(600);
});

test('일괄 신청은 기존 지점, 엑셀 전시장 변경은 미리보기의 변경 후 지점으로 계산', async () => {
    mockApi();
    const row = { serviceId: 'TEST', buyAmt: 5000000, after: { model: dsNewCar.CAR_NM }, changedFields: ['spaceGb'], branchId: '02' };
    const original = await calculateSupplyAmountRow(row, {}, {});
    const changed = await calculateSupplyAmountRow(row, {}, {}, false, true);
    expect(changed.totalAmt - original.totalAmt).toBe(3000);
    expect(changed.applyRow.preregAmt).toBe(changed.totalAmt);
    expect(changed.applyRow.payments.find(p => p.payKd === 'BFEE')).toMatchObject({ prePayAmt: 3600, payAmt: 3600 });
});

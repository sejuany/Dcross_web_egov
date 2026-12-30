import { fireEvent, render, screen, within } from '@testing-library/react';
import axios from 'axios';
import { gf } from '../../../utils/utils';
import NewcarRequest from '../NewcarRequest';

jest.mock('axios', () => ({ post: jest.fn() }));
jest.mock('react-router-dom', () => ({
    useLocation: () => ({ pathname: '/newcar/newcar-request', state: { receiptNo: 'TEST' } }),
    useNavigate: () => jest.fn()
}));
jest.mock('../../../context/TabContext', () => ({ useTabs: () => ({ tabs: [] }) }));
jest.mock('ag-grid-react', () => ({ AgGridReact: () => null }));
jest.mock('../NumPlateSelectModal', () => () => null);
jest.mock('../../common/AddressSearchModal', () => () => null);
jest.mock('../NewCarReceiptModal', () => () => null);
jest.mock('../BondReceiptModal', () => () => null);

const originalFetch = global.fetch;
afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    axios.post.mockReset();
});

async function openRequest(company, base, branch = '서울특별시') {
    jest.spyOn(gf, 'getCodes').mockResolvedValue({});
    jest.spyOn(gf, 'alert').mockResolvedValue();
    const data = {
        dsService: { SERVICE_ID: 'TEST', COMPANY_ID: company, BRANCH_ID: '01', PROC_ST: 'W_REQ' },
        dsUserInfo: { MEMBER_GB: 'CA', COMPANY_ID: company, BRANCH_ID: '02' },
        dsBranchList: [
            { COMPANY_ID: company, BRANCH_ID: '02', ADDRESS: '부산광역시' },
            { COMPANY_ID: company, BRANCH_ID: '01', ADDRESS: branch }
        ],
        dsNewCar: {
            TASK_CD: 'NORML', CARID_NO: '12345678901234567', REQ_CAR_NO: '11가1111', REG_GB: 'B',
            REG_NO: '1', OWNER_NM: '테스트', RATIO_NO: '100', MPHONE_NO: '1', ADDRESS: '부산광역시',
            RT_ACC_NM: '1', BASE_ADDRESS: base, RT_ACC_NO: '1', NUMPLATE_GB: 'F', PAY_GB: 'B',
            BUY_AMT: 5000000, FUEL_CD: 'a', CAR_CC: 2000, NTAX_TRGET_CD: '00', BOND_DC: 'SELL',
            RT_BANK_CD: '1', RETURN_NO: '1', RETURN_NM: '테스트'
        },
        dsPaymentList: [{ PAY_KD: 'BFEE', PAY_AMT: 0, PRE_PAY_AMT: 0 }]
    };
    global.fetch = jest.fn().mockResolvedValue({ json: async () => ({ success: true, data }) });
    axios.post.mockResolvedValue({ data: { success: false } });
    render(<NewcarRequest />);
    await screen.findByDisplayValue('TEST');
}

test.each([
    ['WA001', '서울특별시', '신청', 600],
    ['WA001', '경기도', '저장', 3600],
    ['WA001', '세종특별자치시', '저장', 0],
    ['OTHER', '서울특별시', '저장', 3600]
])('%s 일반 신규등록 %s %s 시 미리보기와 전송 수수료 일치', async (company, base, action, fee) => {
    await openRequest(company, base);
    fireEvent.click(screen.getByText(action === '저장' ? '조회' : '신청'));
    const row = screen.getByText('채권처리수수료').closest('tr');
    expect(within(row).getByRole('cell').textContent).toBe(`${fee.toLocaleString()} 원`);
    fireEvent.click(within(row.closest('.estimate-modal-container')).getByText(action));
    expect(axios.post).toHaveBeenCalledTimes(1);
    const [url, payload] = axios.post.mock.calls[0];
    expect(url).toBe('/api/newcar/process');
    const payment = payload.dsPaymentList.find(item => item.PAY_KD === 'BFEE');
    expect(Number(payment.PAY_AMT)).toBe(fee);
    expect(Number(payment.PRE_PAY_AMT)).toBe(fee);
    expect(Number(payload.dsNewCar.TOTAL_AMT)).toBe(483000 + fee);
    expect(payload.dsNewCar.PREREG_AMT).toBe(483000 + fee);
});

test('전시장 주소 누락 시 미리보기와 신청을 중단한다', async () => {
    await openRequest('WA001', '서울특별시', '');
    fireEvent.click(screen.getByText('신청'));
    expect(gf.alert).toHaveBeenCalledWith(expect.stringContaining('전시장'));
    expect(screen.queryByText('예상금액 확인')).toBeNull();
    expect(axios.post).not.toHaveBeenCalled();
});

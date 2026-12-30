import { fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';
import NumPlateAppLogin from '../NumPlateAppLogin';
import NumPlatePasswordReset from '../NumPlatePasswordReset';

const mockLocation = window.location;
jest.mock('axios', () => ({ post: jest.fn(), isAxiosError: (error) => error.isAxiosError }));
jest.mock('react-router-dom', () => ({
  Link: ({ to, children }) => <a href={to}>{children}</a>,
  useLocation: () => mockLocation,
  useNavigate: () => jest.fn(),
}));
jest.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

beforeEach(() => {
  localStorage.removeItem('numplateapp.login-guide-complete');
  axios.post.mockReset();
});

afterEach(() => jest.restoreAllMocks());

test('PC 첫 방문에는 가이드를 직접 열고 어느 단계에서든 다른 안내를 선택할 수 있다', () => {
  render(<NumPlateAppLogin />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '가이드 보기' }));
  fireEvent.click(screen.getByRole('button', { name: /휴대폰에 앱 설치하기/ }));
  fireEvent.click(screen.getByRole('button', { name: '다른 안내 보기' }));
  fireEvent.click(screen.getByRole('button', { name: /로그인 따라하기/ }));
  expect(screen.getByRole('dialog')).toHaveTextContent('「로그인 상태 유지」');
  fireEvent.click(screen.getByRole('button', { name: '다음' }));
  fireEvent.click(screen.getByRole('button', { name: '다른 안내 보기' }));
  expect(screen.getByRole('heading', { name: '앱 설치 및 로그인 가이드' })).toBeInTheDocument();
});

test('모바일 첫 방문의 바로 로그인은 인증 요청 없이 안내를 닫고 다음 방문에 다시 열지 않는다', () => {
  jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android');
  const { unmount } = render(<NumPlateAppLogin />);
  fireEvent.click(screen.getByRole('button', { name: '바로 로그인' }));
  expect(screen.getByLabelText('휴대폰 번호')).toBeEnabled();
  expect(axios.post).not.toHaveBeenCalled();
  unmount();
  render(<NumPlateAppLogin />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

function submitPhone(value) {
  render(<NumPlateAppLogin />);
  const phone = screen.getByLabelText('휴대폰 번호');
  fireEvent.change(phone, { target: { value } });
  fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'test' } });
  fireEvent.click(screen.getByRole('button', { name: '로그인' }));
  return phone;
}

test('구분자가 있는 번호를 온전히 보내고 연결 실패 시 입력값과 재시도 안내를 유지한다', async () => {
  axios.post.mockRejectedValueOnce({ isAxiosError: true });
  const phone = submitPhone('010-0000-0000');
  const alert = await screen.findByRole('alert');
  expect(phone).not.toHaveAttribute('maxlength');
  expect(phone).toHaveValue('01000000000');
  expect(axios.post).toHaveBeenCalledWith('/api/numplateapp/login', expect.objectContaining({ phone: '01000000000' }));
  expect(alert).toHaveTextContent('네트워크 연결');
  expect(alert).toHaveFocus();
  expect(screen.getByLabelText('비밀번호')).toHaveValue('test');
});

test.each(['1234567', '010000000001'])('범위를 벗어난 번호 %s는 자르거나 전송하지 않는다', (value) => {
  expect(submitPhone(value)).toHaveValue(value);
  expect(screen.getByRole('alert')).toHaveTextContent('8~11자리');
  expect(axios.post).not.toHaveBeenCalled();
});

test('인증 실패 시 서버 안내를 표시하고 번호 수정 시 지운다', async () => {
  axios.post.mockRejectedValueOnce({ response: { status: 401, data: { message: '로그인 정보를 확인해 주세요.' } } });
  const phone = submitPhone('12345678');
  expect(await screen.findByRole('alert')).toHaveTextContent('로그인 정보를 확인해 주세요.');
  fireEvent.change(phone, { target: { value: '123456789' } });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('설정 방법을 안내한 뒤 같은 탭에 발급 링크를 열면 주소에서 비밀값을 지우고 입력 폼을 표시한다', () => {
  const { rerender } = render(<NumPlatePasswordReset />);
  expect(screen.getByText(/관리자에게 비밀번호 설정 링크를 요청/)).toBeInTheDocument();
  expect(screen.queryByLabelText('새 비밀번호')).not.toBeInTheDocument();

  window.history.replaceState(null, '', '#token=fixture');
  rerender(<NumPlatePasswordReset />);
  expect(window.location.hash).toBe('');
  expect(screen.getByLabelText('새 비밀번호')).toBeInTheDocument();
});

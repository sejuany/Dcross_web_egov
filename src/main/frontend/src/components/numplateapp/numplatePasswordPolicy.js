const MIN_LENGTH = 12;
const MAX_LENGTH = 20;

// HTML maxLength는 UTF-16 단위이므로 실제 글자 수는 유효성 검사에서 따로 확인한다.
export const NEW_PASSWORD_INPUT_MAX_LENGTH = MAX_LENGTH * 2;
export const NEW_PASSWORD_RULES = '12~20자로 입력하고 영문 대문자, 숫자, 특수기호(예: !, @, #)를 각각 하나 이상 넣어 주세요.';

export function getNewPasswordChecks(password) {
  const length = [...password].length;
  return {
    length: length >= MIN_LENGTH && length <= MAX_LENGTH,
    uppercase: /[A-Z]/.test(password),
    digit: /[0-9]/.test(password),
    symbol: /[\p{P}\p{S}]/u.test(password),
  };
}

export function validateNewPassword(password, confirmation) {
  const checks = getNewPasswordChecks(password);
  if (!checks.length) return '새 비밀번호를 12~20자로 입력해 주세요.';
  if (!checks.uppercase || !checks.digit || !checks.symbol) {
    return '영문 대문자, 숫자, 특수기호를 각각 하나 이상 넣어 주세요.';
  }
  return password !== confirmation ? '새 비밀번호가 일치하지 않습니다.' : '';
}

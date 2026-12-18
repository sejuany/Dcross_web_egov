import React, { useId, useState } from 'react';
import { Check, Circle, Eye, EyeOff, X } from 'lucide-react';
import { getNewPasswordChecks, NEW_PASSWORD_INPUT_MAX_LENGTH } from './numplatePasswordPolicy';

const CHECK_LABELS = {
  length: '12~20자',
  uppercase: '영문 대문자',
  digit: '숫자',
  symbol: '특수기호',
};

const CHECK_STATES = {
  pending: { icon: Circle, text: '검사 전' },
  met: { icon: Check, text: '충족' },
  unmet: { icon: X, text: '미충족' },
};

export default function NumPlateNewPasswordField({ value, onChange, disabled, inlineRules }) {
  const id = useId();
  const rulesId = inlineRules ? `${id}-rules` : 'numplate-password-rules';
  const [visible, setVisible] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const password = value ?? inputValue;
  const checks = getNewPasswordChecks(password);
  const showPassword = visible && !disabled;
  const toggleLabel = showPassword ? '새 비밀번호 숨기기' : '새 비밀번호 보기';

  const handleChange = (event) => {
    if (value === undefined) setInputValue(event.target.value);
    onChange?.(event);
  };

  return (
    <div className="numplate-password-field">
      <div className={inlineRules ? 'numplate-password-label-row' : undefined}>
        <label htmlFor={id}><span>새 비밀번호</span></label>
        {inlineRules && <span id={rulesId} className="numplate-password-rules">{inlineRules}</span>}
      </div>
      <div className="numplate-password-input">
        <input
          id={id}
          name="newPassword"
          type={showPassword ? 'text' : 'password'}
          value={value}
          onChange={handleChange}
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={NEW_PASSWORD_INPUT_MAX_LENGTH}
          aria-describedby={rulesId}
          required
          disabled={disabled}
        />
        <button
          type="button"
          aria-label={toggleLabel}
          aria-controls={id}
          title={toggleLabel}
          onClick={() => setVisible((current) => !current)}
          disabled={disabled}
        >
          {showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
        </button>
      </div>
      <ul className="numplate-password-checks" aria-label="새 비밀번호 조건" aria-live="polite">
        {Object.entries(CHECK_LABELS).map(([rule, label]) => {
          const state = !password ? 'pending' : checks[rule] ? 'met' : 'unmet';
          const { icon: Icon, text } = CHECK_STATES[state];
          return (
            <li key={rule} data-state={state}>
              <Icon size={15} aria-hidden="true" />
              {label}
              <span className="numplate-password-check-status"> {text}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

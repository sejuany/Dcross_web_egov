import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const MONTH_FORMAT = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long' });
const KOREA_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
});
const PICKER_WIDTH = 260;
const PICKER_HEIGHT = 315;
const VIEWPORT_GAP = 8;

const getTodayInKorea = () => {
    const parts = Object.fromEntries(KOREA_DATE_FORMAT.formatToParts(new Date()).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
};

const WaRegistrationDatePicker = ({ previousDate, anchor, trigger, onClose, onApply }) => {
    const today = getTodayInKorea();
    const [selectedDate, setSelectedDate] = useState('');
    const [month, setMonth] = useState(() => new Date(`${previousDate || today}T00:00:00`));
    const dialogRef = useRef(null);

    useEffect(() => {
        dialogRef.current?.focus();
    }, []);

    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const firstWeekday = new Date(year, monthIndex, 1).getDay();
    const dayCount = new Date(year, monthIndex + 1, 0).getDate();
    const datePrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}-`;
    const left = Math.max(VIEWPORT_GAP, Math.min(anchor.left, window.innerWidth - PICKER_WIDTH - VIEWPORT_GAP));
    const opensAbove = anchor.bottom + PICKER_HEIGHT > window.innerHeight && anchor.top > PICKER_HEIGHT;
    const position = opensAbove
        ? { left, bottom: window.innerHeight - anchor.top + VIEWPORT_GAP }
        : { left, top: Math.min(anchor.bottom + VIEWPORT_GAP, Math.max(VIEWPORT_GAP, window.innerHeight - PICKER_HEIGHT)) };

    return createPortal(
        <div className="wa-registration-date-layer" role="presentation" onMouseDown={event => {
            if (event.target === event.currentTarget) onClose();
        }}>
            <section className="wa-registration-date-picker" style={position} ref={dialogRef}
                role="dialog" aria-modal="true" aria-label="등록예정일 선택" tabIndex={-1}
                onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
                <header>
                    <button type="button" aria-label="이전 달" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}>
                        <ChevronLeft size={16} />
                    </button>
                    <strong aria-live="polite">{MONTH_FORMAT.format(month)}</strong>
                    <button type="button" aria-label="다음 달" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}>
                        <ChevronRight size={16} />
                    </button>
                </header>
                <div className="wa-registration-date-grid">
                    {WEEKDAYS.map(day => <span key={day}>{day}</span>)}
                    {Array.from({ length: firstWeekday }, (_, index) => <span key={`blank-${index}`} />)}
                    {Array.from({ length: dayCount }, (_, index) => {
                        const day = index + 1;
                        const date = `${datePrefix}${String(day).padStart(2, '0')}`;
                        const isPreviousDate = date === previousDate;
                        return (
                            <button key={date} type="button" className={isPreviousDate ? 'wa-registration-date-previous' : undefined}
                                aria-label={isPreviousDate ? `${date} (기존 등록예정일)` : date}
                                disabled={date < today} aria-pressed={selectedDate === date}
                                onClick={() => setSelectedDate(isPreviousDate ? '' : date)}>
                                {day}
                            </button>
                        );
                    })}
                </div>
                <footer>
                    <button type="button" className="wa-status-action outline" onClick={onClose}>취소</button>
                    <button type="button" className="wa-status-action primary" disabled={!selectedDate || selectedDate < today}
                        onClick={() => onApply(selectedDate)}>적용</button>
                </footer>
            </section>
        </div>, trigger.closest('.wa-shell') || document.body
    );
};

export default WaRegistrationDatePicker;

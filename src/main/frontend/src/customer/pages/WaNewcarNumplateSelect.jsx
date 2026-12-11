import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import axios from 'axios';
import html2canvas from 'html2canvas';
import { AlertCircle, ArrowRight, CarFront, CheckCircle2, Pencil, ScanLine, UserRound, FileText, XCircle } from 'lucide-react';
import '../styles/CustomerPage.css';
import corporatePaintPlate from '../img/corporate-paint.jpg';
import corporateFilmPlate from '../img/corporate-film.jpg';

const numplateTypeOptions = [
	{ value: '2G', label: '법인 페인트', image: corporatePaintPlate },
	{ value: 'FG', label: '법인 필름', image: corporateFilmPlate }
];

const normalizePublicToken = (value) => {
	let token = String(value || '').trim();
	const nestedIndex = token.lastIndexOf('?t=');
	if (nestedIndex >= 0) token = token.substring(nestedIndex + 3).trim();
	return /^[A-Za-z0-9_-]{20,128}$/.test(token) ? token : '';
};

const requiresRefundEntry = (result) => {
    const saved = result?.refundInfo;
    return Boolean(result?.requiresRefundInfo)
        || [saved?.RETURN_NM, saved?.RT_BANK_CD, saved?.MASKED_RETURN_NO].some(value => !String(value ?? '').trim());
};

const RegistrationChecklist = ({ data }) => (
	<div className="numplate-registration-guide">
		<section>
			<h5>원활한 차량 등록을 위해 아래 항목도 확인해 주세요!</h5>
			<ul>
				<li>차량대금 납부</li>
				<li>등록비용 납부</li>
				<li>자동차보험 가입</li>
			</ul>
		</section>
		<section>
			<h5>[자동차보험 가입 안내]</h5>
			<ul>
				<li>가입 필수 기한 : {data.insuranceDeadline || '-'} 까지</li>
				<li>보험 시작일 : {data.insuranceStartDate || '-'} 부터 ~</li>
				<li>반드시 차대번호 <strong>{data.carIdNo || '-'}</strong>로 가입 (차량번호 가입 불가)</li>
				<li>차대번호에는 영문 I, O, Q가 사용되지 않습니다.</li>
			</ul>
		</section>
	</div>
);

const WaNewcarNumplateSelect = () => {
    const [searchParams] = useSearchParams();
    // 과거 중첩 링크는 마지막 ?t= 값을 사용하되, 서버와 같은 토큰 문자·길이만 허용한다.
    const token = normalizePublicToken(searchParams.get('t'));
    const [data, setData] = useState(null);
    const [selected, setSelected] = useState('');
    const [message, setMessage] = useState('');
    const [loading, setLoading] = useState(true);
    const [refundInfo, setRefundInfo] = useState({ RETURN_NM: '', RT_BANK_CD: '', RETURN_NO: '' });
    const [refundStepComplete, setRefundStepComplete] = useState(false);
    const [editingRefund, setEditingRefund] = useState(false);
    const [showRefundConfirm, setShowRefundConfirm] = useState(false);
    const [savingRefund, setSavingRefund] = useState(false);
    const [remainingSeconds, setRemainingSeconds] = useState(null);
    const [wobblingIndex, setWobblingIndex] = useState(-1);
    const [showLookupConsent, setShowLookupConsent] = useState(false);
    const [lookupConsentChecked, setLookupConsentChecked] = useState(false);
    const [showSelectionConfirm, setShowSelectionConfirm] = useState(false);
	const [selectedNumplateType, setSelectedNumplateType] = useState('');
	const [showNumplateTypeConfirm, setShowNumplateTypeConfirm] = useState(false);
	const [numplateTypeConfirmChecked, setNumplateTypeConfirmChecked] = useState(false);
	const [showErrorReport, setShowErrorReport] = useState(false);
	const [showReportSuccess, setShowReportSuccess] = useState(false);
	const [reportSymptom, setReportSymptom] = useState('');
	const [reportFeature, setReportFeature] = useState('');
	const [reportCarNo, setReportCarNo] = useState('');
	const [reportErrorMsg, setReportErrorMsg] = useState('');
	const [reportSubmitting, setReportSubmitting] = useState(false);
    const selectedRef = useRef('');
    const cardRef = useRef(null);
    const contentRef = useRef(null);
    const capturePromiseRef = useRef(null);

	// URL의 공개 토큰만 서버로 보내며, 고객/차량/번호 목록과 서버 기준 만료 시각을 조회한다.
	useEffect(() => {
        let active = true;
        setLoading(true);
        setData(null);
        setMessage('');
        setRefundStepComplete(false);
        setEditingRefund(false);
        setShowRefundConfirm(false);
        axios({ method: 'get', url: '/api/customer/numplate-selection', params: { token } })
            .then(({ data: response }) => {
                if (!active) return;
                setData(response.result);
                setSelected(response.result.selectedCarNo || '');
                setRefundInfo({
                    RETURN_NM: response.result.refundInfo?.RETURN_NM || '',
                    RT_BANK_CD: response.result.refundInfo?.RT_BANK_CD || '',
                    RETURN_NO: ''
                });
            })
            .catch(e => {
                if (active) setMessage(e.response?.data?.message || '번호판 선택 링크를 확인할 수 없습니다.');
            })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [token]);

	// WAS가 계산한 남은 시간을 사용해 고객 기기 시계 변경이 카운트다운에 영향을 주지 않게 한다.
	useEffect(() => {
        if (data?.remainingMillis == null || data.selectedCarNo) {
            setRemainingSeconds(null);
            return;
        }
        const expiresAt = performance.now() + data.remainingMillis;
        const tick = () => setRemainingSeconds(Math.max(0, Math.ceil((expiresAt - performance.now()) / 1000)));
        tick();
        const timer = setInterval(tick, 1000);
        return () => clearInterval(timer);
    }, [data?.remainingMillis, data?.selectedCarNo]);

	// 선택하지 않은 번호 중 하나를 5초마다 무작위로 흔들어 선택을 자연스럽게 유도한다.
	useEffect(() => {
		selectedRef.current = selected;
	}, [selected]);

	useEffect(() => {
		setWobblingIndex(-1);
		const carNos = data?.carNos || [];
		if (!data?.selectionStarted || !carNos.length) return undefined;

		let previous = -1;
		const timer = window.setInterval(() => {
			const candidates = carNos
				.map((item, index) => ({ carNo: item.CAR_NO, index }))
				.filter(candidate => candidate.carNo !== selectedRef.current && candidate.index !== previous);
			if (!candidates.length) return;
			previous = candidates[Math.floor(Math.random() * candidates.length)].index;
			setWobblingIndex(previous);
		}, 5000);

		return () => window.clearInterval(timer);
	}, [data?.carNos, data?.selectionStarted]);

    const openRefundConfirm = event => {
        event.preventDefault();
        const bankExists = data?.refundBanks?.some(bank => bank.CODE_ID === refundInfo.RT_BANK_CD);
        const returnNo = refundInfo.RETURN_NO.trim();
        const validReturnNo = returnNo
            ? /^[0-9]+(?:-[0-9]+)*$/.test(returnNo) && returnNo.replace(/-/g, '').length <= 30
            : canKeepRefundAccount;
        if (!refundInfo.RETURN_NM.trim() || !bankExists
            || !validReturnNo) {
            setMessage('환불 예금주, 은행, 계좌번호를 확인해 주세요.');
            return;
        }
        setMessage('');
        setShowRefundConfirm(true);
    };

    const saveRefundInfo = async () => {
        if (savingRefund) return;
        setSavingRefund(true);
        setMessage('');
        try {
            const { data: response } = await axios({
                method: 'post', url: '/api/customer/numplate-selection/refund-info',
                data: {
                    TOKEN: token,
                    RETURN_NM: refundInfo.RETURN_NM.trim(),
                    RT_BANK_CD: refundInfo.RT_BANK_CD,
                    RETURN_NO: refundInfo.RETURN_NO.trim()
                }
            });
            if (requiresRefundEntry(response.result)) {
                throw new Error('환불정보 저장 결과를 확인할 수 없습니다.');
            }
            setData(response.result);
            setSelected(response.result.selectedCarNo || '');
            setRefundStepComplete(true);
            setEditingRefund(false);
            setShowRefundConfirm(false);
            setRefundInfo({ RETURN_NM: '', RT_BANK_CD: '', RETURN_NO: '' });
        } catch (error) {
            setMessage(error.response?.data?.message || '환불정보를 저장하지 못했습니다. 다시 확인해 주세요.');
        } finally {
            setSavingRefund(false);
        }
    };

	// 실제 조회 버튼을 누른 시점에만 서버가 조회 횟수와 조회 시작 시각을 기록한다.
	const startSelection = async () => {
		setShowLookupConsent(false);
		setLookupConsentChecked(false);
		setLoading(true);
		setMessage('');
		try {
			const { data: response } = await axios({
				method: 'post', url: '/api/customer/numplate-selection/start', data: { TOKEN: token }
			});
			setData(response.result);
			setSelected(response.result.selectedCarNo || '');
		} catch (e) {
			setMessage(e.response?.data?.message || '번호판 정보를 조회할 수 없습니다.');
		} finally {
			setLoading(false);
		}
	};

	const closeLookupConsent = () => {
		setShowLookupConsent(false);
		setLookupConsentChecked(false);
	};

	const saveNumplateType = async () => {
		if (loading || (!fixedNumplateType && (!selectedNumplateType || !numplateTypeConfirmChecked))) return;
		const numplateGb = fixedNumplateType ? '2G' : selectedNumplateType;
		setShowNumplateTypeConfirm(false);
		setNumplateTypeConfirmChecked(false);
		setLoading(true);
		setMessage('');
		try {
			const { data: response } = await axios({
				method: 'post', url: '/api/customer/numplate-selection/type',
				data: { TOKEN: token, NUMPLATE_GB: numplateGb }
			});
			setData(response.result);
			setSelectedNumplateType('');
		} catch (e) {
			setMessage(e.response?.data?.message || '번호판 종류를 저장할 수 없습니다.');
		} finally {
			setLoading(false);
		}
	};

	// 화면에서는 선택/확인창 열림/취소만 전송하고, 확정 요청/성공/실패는 서버가 실제 처리 결과로 기록한다.
	// 행동 전송 실패가 실제 번호 선택을 막지는 않는다. DOM_STATE 등 자동 화면 진단은 전송하지 않는다.
	const recordAction = (event, carNo = selected) => {
		axios({
			method: 'post', url: '/api/customer/numplate-selection/actions',
			data: { TOKEN: token, EVENT_CD: event, CAR_NO: carNo }
		}).catch(() => console.warn('번호판 행동 이력 전송 실패'));
	};

	const captureCurrentScreen = () => html2canvas(document.querySelector('.numplate-customer-page'), {
		useCORS: true,
		scale: Math.min(window.devicePixelRatio || 1, 2),
		ignoreElements: element => element.dataset?.numplateReportIgnore === 'true'
	}).then(canvas => canvas.toDataURL('image/png'));

	const openErrorReport = () => {
		// 입력 팝업이 화면을 가리기 전에 고객이 오류를 겪은 화면을 캡처한다.
		capturePromiseRef.current = captureCurrentScreen().catch(() => '');
		setReportSymptom('');
		setReportFeature('');
		setReportCarNo(selected || '');
		setReportErrorMsg('');
		setShowErrorReport(true);
	};

	const submitErrorReport = async () => {
		if (!reportSymptom.trim() && !reportFeature.trim() && !reportCarNo.trim()) {
			setReportErrorMsg('오류 내용을 입력해 주세요.');
			return;
		}
		setReportSubmitting(true);
		setReportErrorMsg('');
		try {
			let image;
			try {
				image = await (capturePromiseRef.current || Promise.resolve(''));
				// 최초 캡처에 실패했으면 팝업을 제외하고 다시 캡처해 내용과 이미지를 함께 접수한다.
				if (!image) image = await captureCurrentScreen();
			} catch {
				setReportErrorMsg('화면을 캡쳐하지 못했습니다. 새로고침 후 다시 제출해 주세요.');
				return;
			}
			await axios({ method: 'post', url: '/api/customer/numplate-selection/report', data: {
				TOKEN: token, SYMPTOM: reportSymptom, FEATURE: reportFeature, CAR_NO: reportCarNo, IMAGE: image
			} });
			setShowErrorReport(false);
			setShowReportSuccess(true);
		} catch (error) {
			setReportErrorMsg(error.response?.data?.message || '오류 제출에 실패했습니다.');
		} finally {
			setReportSubmitting(false);
		}
	};

	const confirm = async () => {
        if (!selected) return setMessage('번호판을 선택해 주세요.');
        setShowSelectionConfirm(false);
        setLoading(true);
        try {
            const { data: response } = await axios({
                method: 'post', url: '/api/customer/numplate-selection/confirm',
                data: { TOKEN: token, CAR_NO: selected }
            });
            setData(prev => ({ ...prev, selectedCarNo: response.result.carNo }));
            setMessage(`${response.result.carNo} 번호가 선택되었습니다.`);
        } catch (e) {
            setMessage(e.response?.data?.message || '번호판 선택 중 오류가 발생했습니다.');
        } finally {
            setLoading(false);
        }
    };

	const expired = remainingSeconds === 0;
	const canStart = Boolean(data?.canStart);
	// 희망번호/조회 시각이 시작 가능 상태가 아니거나 5분이 지난 경우 조회 불가로 처리한다.
	const selectionUnavailable = Boolean(data)
		&& !canStart
		&& (!data.selectionStarted || data.remainingMillis == null || expired);
	const remainingText = remainingSeconds == null
	    ? '--:--'
	    : `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`;
	const urgency = remainingSeconds != null && remainingSeconds > 0 && remainingSeconds <= 30
		? 'critical'
		: remainingSeconds != null && remainingSeconds > 30 && remainingSeconds <= 120
			? 'warning'
			: 'active';
    const requiresRefundInfo = requiresRefundEntry(data);
    const showRefundStep = Boolean(data) && (requiresRefundInfo || !refundStepComplete);
    const savedRefundInfo = data?.refundInfo;
    const maskedRefundAccount = savedRefundInfo?.MASKED_RETURN_NO || '';
    const refundAccountHint = '- 계좌번호는 끝 4자리만 표시됩니다.';
    const canKeepRefundAccount = Boolean(maskedRefundAccount) && refundInfo.RT_BANK_CD === savedRefundInfo.RT_BANK_CD;
    const savedRefundBankName = data?.refundBanks?.find(bank => bank.CODE_ID === savedRefundInfo?.RT_BANK_CD)?.CODE_NM
        || savedRefundInfo?.RT_BANK_CD || '';
    const refundBankName = data?.refundBanks?.find(bank => bank.CODE_ID === refundInfo.RT_BANK_CD)?.CODE_NM || '';
	const requiresNumplateTypeSelection = Boolean(data?.requiresNumplateTypeSelection);
	const fixedNumplateType = requiresNumplateTypeSelection && data?.fixedNumplateType === true;
	const selectedNumplateTypeLabel = numplateTypeOptions.find(
		option => option.value === selectedNumplateType
	)?.label || '';
	const selectedNumplateTypeOption = numplateTypeOptions.find(
		option => option.value === selectedNumplateType
	);
	const savedNumplateGb = String(data?.numplateGb || '').toUpperCase();
	const savedNumplateTypeLabel = savedNumplateGb.length >= 2 && savedNumplateGb[1] === 'G'
		? savedNumplateGb === 'FG' ? '법인 필름' : savedNumplateGb === '2G' ? '법인 페인트' : ''
		: '';

    const isSelectingNumber = Boolean(data?.selectionStarted)
        && !data.selectedCarNo
        && !showRefundStep
        && !requiresNumplateTypeSelection
        && !data.lookupFailed
        && !selectionUnavailable;

    // 모바일 번호 선택 중 내용이 화면보다 길 때만 세로 비율을 줄인다. 팝업은 별도로 표시한다.
    useLayoutEffect(() => {
        const card = cardRef.current;
        const content = contentRef.current;
        if (!isSelectingNumber) {
            content.style.removeProperty('--numplate-content-scale');
            return;
        }
        let observer;
        const fitContent = () => {
            if (window.innerWidth > 768) {
                content.style.removeProperty('--numplate-content-scale');
                return;
            }
            const style = window.getComputedStyle(card);
            const availableHeight = card.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
            const contentHeight = content.offsetHeight;
            content.style.setProperty('--numplate-content-scale',
                contentHeight > 0 ? Math.min(1, Math.max(0, availableHeight) / contentHeight) : 1);
        };
        const observeLayout = () => {
            observer?.disconnect();
            if (window.innerWidth <= 768) {
                observer = new ResizeObserver(fitContent);
                observer.observe(card);
                observer.observe(content);
            }
            fitContent();
        };
        observeLayout();
        window.addEventListener('resize', observeLayout);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', observeLayout);
        };
    }, [isSelectingNumber]);

    const buttonDisabled = loading || selectionUnavailable || Boolean(data?.selectionStarted && !selected);

	return (
        <div className={`customer-page numplate-customer-page numplate-${urgency}${isSelectingNumber ? ' numplate-selection-active' : ''}`}>
            <div className={`customer-card numplate-customer-card${showRefundStep ? ' numplate-refund-card' : ''}`} ref={cardRef}>
                <div className="numplate-card-content" ref={contentRef}>
                <div className="numplate-page-heading">
                    <span className="numplate-heading-icon"><CarFront size={26} /></span>
                    <div className="numplate-heading-text">
						<h3>
							{showRefundStep ? '환불정보입력'
								: fixedNumplateType ? '번호판 종류 안내'
								: requiresNumplateTypeSelection ? '번호판 종류 선택' : '차량 번호 선택'}
							{!showRefundStep && !requiresNumplateTypeSelection && savedNumplateTypeLabel
								&& <span className="numplate-heading-type">{savedNumplateTypeLabel}</span>}
						</h3>
						<p>{showRefundStep
                            ? '차량 등록 완료 후 환불 금액 발생 시, 해당 정보로 환불됩니다.'
                            : fixedNumplateType ? '법인 페인트 번호판이 배송됩니다.'
                            : requiresNumplateTypeSelection
                                ? '원하시는 번호판 종류를 먼저 선택해 주세요.'
                                : '번호 조회 후 5분이 지나면 오늘은 다시 조회할 수 없습니다.'}</p>
					</div>
					{/* 번호판 종류 안내 단계의 오류제출은 잠시 숨긴다. 다시 표시할 때 !fixedNumplateType 조건을 제거한다. */}
					{token && !showRefundStep && !fixedNumplateType
						&& <button type="button" className="numplate-report-btn" onClick={openErrorReport}>오류제출</button>}
                </div>

                {data && !showRefundStep && (
                    <div className="numplate-car-summary">
                        <div><UserRound size={18} /><span>고객명<strong>{data.customerName || '-'}</strong></span></div>
                        <div><ScanLine size={18} /><span>차대번호<strong>{data.carIdNo || '-'}</strong></span></div>
                        <div><CarFront size={18} /><span>차명<strong>{data.carName || '-'}</strong></span></div>
                        <div><FileText size={18} /><span>주문번호<strong>{data.linkId || '-'}</strong></span></div>
                    </div>
                )}

                {showRefundStep && (requiresRefundInfo || editingRefund) ? (
                    <form className="numplate-refund-form" onSubmit={openRefundConfirm}>
                        <fieldset className="numplate-refund-panel numplate-refund-fields" disabled={savingRefund}>
                            <div className="numplate-refund-row">
                                <label htmlFor="numplate-refund-name">환불 예금주</label>
                                <input id="numplate-refund-name" className="customer-input" required
                                    maxLength={50} autoComplete="name" value={refundInfo.RETURN_NM}
                                    onChange={event => setRefundInfo(prev => ({ ...prev, RETURN_NM: event.target.value }))} />
                            </div>
                            <div className="numplate-refund-row">
                                <label htmlFor="numplate-refund-bank">환불 은행</label>
                                <select id="numplate-refund-bank" className="customer-input" required
                                    value={refundInfo.RT_BANK_CD}
                                    onChange={event => setRefundInfo(prev => ({ ...prev, RT_BANK_CD: event.target.value }))}>
                                    <option value="">은행 선택</option>
                                    {data.refundBanks?.map(bank => (
                                        <option key={bank.CODE_ID} value={bank.CODE_ID}>{bank.CODE_NM}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="numplate-refund-row">
                                <label htmlFor="numplate-refund-account">환불 계좌번호</label>
                                <input id="numplate-refund-account" className="customer-input" required={!canKeepRefundAccount}
                                    inputMode="numeric" maxLength={40} autoComplete="off"
                                    placeholder={canKeepRefundAccount ? maskedRefundAccount : '계좌번호 입력'}
                                    value={refundInfo.RETURN_NO}
                                    onChange={event => setRefundInfo(prev => ({
                                        ...prev, RETURN_NO: event.target.value.replace(/[^0-9-]/g, '')
                                    }))} />
                            </div>
                        </fieldset>
                        {canKeepRefundAccount && (
                            <p className="numplate-refund-account-hint">
                                {refundAccountHint} 예금주만 수정할 경우 계좌번호를 새로 입력하지 않아도 됩니다.
                            </p>
                        )}
                        {!showRefundConfirm && message && <p className="numplate-customer-message" role="alert">{message}</p>}
                        <div className="customer-btn-group numplate-refund-submit">
                            {editingRefund && (
                                <button type="button" className="customer-btn customer-btn-outline numplate-refund-cancel" disabled={savingRefund}
                                    onClick={() => {
                                        setEditingRefund(false);
                                        setRefundInfo({
                                            RETURN_NM: savedRefundInfo?.RETURN_NM || '',
                                            RT_BANK_CD: savedRefundInfo?.RT_BANK_CD || '',
                                            RETURN_NO: ''
                                        });
                                        setMessage('');
                                    }}>취소</button>
                            )}
                            <button type="submit" className="customer-btn customer-btn-primary"
                                disabled={savingRefund || !refundInfo.RETURN_NM.trim()
                                    || !refundInfo.RT_BANK_CD
                                    || (!canKeepRefundAccount && !refundInfo.RETURN_NO.trim())}>
                                입력완료
                                <ArrowRight size={17} aria-hidden="true" />
                            </button>
                        </div>
                        {showRefundConfirm && createPortal(
                            <div className="numplate-consent-backdrop">
                                <section className="numplate-consent-modal numplate-refund-confirm" role="dialog"
                                    aria-modal="true" aria-labelledby="numplate-refund-confirm-title">
                                    <h4 id="numplate-refund-confirm-title">환불 정보 확인</h4>
                                    <p><strong>입력하신 환불 정보로 환불이 진행됩니다.</strong></p>
                                    <p>입력하신 환불정보를 확인하시고<br />
                                        [확인]을 눌러 차량 번호를 선택해 주세요.</p>
                                    <p className="numplate-refund-edit-note">(환불정보 수정 시, [닫기] 클릭하여 재입력)</p>
                                    <ul className="numplate-refund-summary">
                                        <li>환불 예금주 : {refundInfo.RETURN_NM.trim()}</li>
                                        <li>환불 은행 : {refundBankName}</li>
                                        <li>환불 계좌 : {refundInfo.RETURN_NO.trim() || maskedRefundAccount}</li>
                                    </ul>
                                    {message && <p className="numplate-customer-message" role="alert">{message}</p>}
                                    <div className="numplate-consent-actions">
                                        <button type="button" className="no" disabled={savingRefund}
                                            onClick={() => { setShowRefundConfirm(false); setMessage(''); }}>닫기</button>
                                        <button type="button" className="yes" disabled={savingRefund} onClick={saveRefundInfo}>
                                            {savingRefund ? '저장 중' : '확인'}
                                        </button>
                                    </div>
                                </section>
                            </div>, cardRef.current
                        )}
                    </form>
                ) : showRefundStep ? (
                    <div className="numplate-refund-form">
                        <dl className="numplate-refund-panel numplate-saved-refund">
                            <div className="numplate-refund-row"><dt>환불 예금주</dt><dd>{savedRefundInfo?.RETURN_NM}</dd></div>
                            <div className="numplate-refund-row"><dt>환불 은행</dt><dd>{savedRefundBankName}</dd></div>
                            <div className="numplate-refund-row"><dt>환불 계좌</dt><dd className="numplate-saved-account">{maskedRefundAccount}</dd></div>
                        </dl>
                        {maskedRefundAccount && (
                            <p className="numplate-refund-account-hint">{refundAccountHint}</p>
                        )}
                        <div className="customer-btn-group numplate-refund-submit">
                            <button type="button" className="customer-btn customer-btn-outline"
                                onClick={() => setEditingRefund(true)}>
                                <Pencil size={16} aria-hidden="true" />
                                환불정보 수정
                            </button>
                            <button type="button" className="customer-btn customer-btn-primary"
                                onClick={() => setRefundStepComplete(true)}>
                                계속하기
                                <ArrowRight size={17} aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                ) : data?.selectedCarNo ? (
                    <div className="numplate-complete" role="status">
                        <CheckCircle2 size={58} />
                        <h4>차량 번호 선택이 완료되었습니다</h4>
                        <div className="numplate-result-number">{data.selectedCarNo}</div>
                        <p>선택한 번호가 정상적으로 등록되었습니다.<br />이제 이 창을 닫으셔도 됩니다.</p>
						<RegistrationChecklist data={data} />
                    </div>
				) : fixedNumplateType ? (
					<div className="numplate-type-notice">
						<div className="numplate-type-image-wrap">
							<img src={corporatePaintPlate} alt="법인 페인트 번호판 예시" />
						</div>
						<strong className="numplate-type-name">법인 페인트</strong>
						<div className="numplate-type-notice-text">
							<p>
								「자동차 등록번호판 등의 기준에 관한 고시」 개정 시행과 함께
								<br className="numplate-type-notice-break" />{' '}
								(신)필름 번호판 수급에 차질이 발생하여
								<br className="numplate-type-notice-break" />{' '}
								페인트 번호판만 제공이 가능한 점 양해 부탁드립니다.
							</p>
							<p className="numplate-type-notice-date">(시행일 2026.11.28)</p>
						</div>
						{message && <p className="numplate-customer-message" role="alert">{message}</p>}
						<div className="customer-btn-group numplate-type-submit">
							<button type="button" className="customer-btn customer-btn-primary"
								data-numplate-control="TYPE_CONFIRM" disabled={loading} onClick={saveNumplateType}>
								{loading ? '처리 중' : '확인'}
							</button>
						</div>
					</div>
				) : requiresNumplateTypeSelection ? (
					<>
						<div className="numplate-type-list" role="radiogroup" aria-label="번호판 종류">
							{numplateTypeOptions.map((option, index) => (
								<label key={option.value}
									className={selectedNumplateType === option.value ? 'selected' : ''}>
									<input type="radio" name="numplateType" value={option.value}
										checked={selectedNumplateType === option.value}
										onChange={() => {
											setSelectedNumplateType(option.value);
											setMessage('');
										}} />
									<span className="numplate-type-image-wrap">
										<img src={option.image} alt={`${option.label} 번호판 예시`} />
									</span>
									<span className="numplate-type-name">{option.label}</span>
									{selectedNumplateType === option.value
										&& <CheckCircle2 className="numplate-type-check" size={25} aria-hidden="true" />}
								</label>
							))}
						</div>

						{message && <p className="numplate-customer-message" role="alert">{message}</p>}
						<div className="customer-btn-group numplate-type-submit">
							<button type="button" className="customer-btn customer-btn-primary"
								data-numplate-control="TYPE_BUTTON" disabled={loading || !selectedNumplateType}
								onClick={() => {
									setNumplateTypeConfirmChecked(false);
									setShowNumplateTypeConfirm(true);
								}}>
								{loading ? '처리 중' : '번호판 종류 선택'}
							</button>
						</div>

						{showNumplateTypeConfirm && selectedNumplateType && createPortal(
							<div className="numplate-consent-backdrop" data-numplate-control="TYPE_BACKDROP">
								<section className="numplate-consent-modal" role="dialog" aria-modal="true"
									aria-labelledby="numplate-type-confirm-title">
									<h4 id="numplate-type-confirm-title">번호판 종류 선택 확인</h4>
									<div className="numplate-type-confirm-image">
										<img src={selectedNumplateTypeOption?.image}
											alt={`${selectedNumplateTypeLabel} 번호판 예시`} />
									</div>
									<p><strong>{selectedNumplateTypeLabel} 번호판</strong>을 선택하셨습니다.</p>
									<label className="numplate-consent-check">
										<input type="checkbox" checked={numplateTypeConfirmChecked}
											onChange={event => setNumplateTypeConfirmChecked(event.target.checked)} />
										<span>번호 선택 시 페인트/필름 수정 불가 확인</span>
									</label>
									<div className="numplate-consent-actions">
										<button type="button" className="no"
											onClick={() => {
												setShowNumplateTypeConfirm(false);
												setNumplateTypeConfirmChecked(false);
											}}>취소</button>
										<button type="button" className="yes"
											data-numplate-control="TYPE_CONFIRM" disabled={!numplateTypeConfirmChecked || loading}
											onClick={saveNumplateType}>확인</button>
									</div>
								</section>
							</div>, cardRef.current
						)}
					</>
				) : data?.lookupFailed ? (
					<div className="numplate-complete numplate-lookup-error" role="alert">
						<AlertCircle size={58} />
						<h4>번호 조회 오류</h4>
						<p>차량번호 선택을 위해<br />아래 번호로 연락 바랍니다.<br />1844-0801 (내선 1번)</p>
					</div>
				) : selectionUnavailable ? (
					<div className="numplate-complete numplate-not-selected" role="status">
						<XCircle size={58} />
						<h4>차량 번호가 선택되지 않았습니다</h4>
						<p className="numplate-not-selected-description">
							다음 영업일에 새로운 번호 선택 문자가 발송될 예정이오니,<br />
							해당 문자를 확인하신 후 번호를 선택해 주세요.<br />
							문의 사항은 1844-0801 로 연락 바랍니다.
						</p>
						<RegistrationChecklist data={data} />
					</div>
                ) : data ? (
                    <>
						{data.selectionStarted && !selectionUnavailable && (
						<div className="wa-numplate-timer" aria-live="polite">
	
						    <div className="wa-numplate-timer-head">
						        <span>{expired ? '선택 시간 종료' : '번호 선택 중'}</span>
						        <strong>{remainingText}</strong>
						    </div>
	
						    {!expired && (
						        <progress
						            max="300"
						            value={remainingSeconds ?? 300}
						        />
						    )}
	
						</div>
						)}

						{data.selectionStarted && !selectionUnavailable && (
                        <div className="numplate-customer-list">
                            {data.carNos?.map((item, index) => (
                                <label key={item.CAR_NO}
									className={`${selected === item.CAR_NO ? 'selected' : ''}${wobblingIndex === index ? ' pick-me' : ''}`.trim()}>
                                    <input type="radio" name="carNo" value={item.CAR_NO}
                                        checked={selected === item.CAR_NO} disabled={expired}
                                        onChange={() => { setSelected(item.CAR_NO); setMessage(''); recordAction('NUMBER_CLICK', item.CAR_NO); }} />
                                    <span>{item.CAR_NO}</span>
									{selected === item.CAR_NO && <b className="numplate-check-icon" aria-hidden="true">✓</b>}
                                </label>
                            ))}
                        </div>
						)}

						{selectionUnavailable && (
							<p className="numplate-expired-message" role="alert">
								번호판을 조회할 수 있는 시간이 지났습니다.
							</p>
						)}

                        {message && <p className="numplate-customer-message" role="alert">{message}</p>}
                        <div className="customer-btn-group">
                            <button type="button" className="customer-btn customer-btn-primary"
								data-numplate-control="PRIMARY_BUTTON" disabled={buttonDisabled}
								onClick={canStart ? () => setShowLookupConsent(true) : () => { setShowSelectionConfirm(true); recordAction('CONFIRM_OPEN'); }}>
								{loading
									? '처리 중'
									: canStart
										? '번호판 조회'
										: selectionUnavailable
											? '번호판 조회 불가'
											: selected
												? `${selected} 선택하기`
												: '번호를 선택해 주세요'}
                            </button>
                        </div>

						{showLookupConsent && createPortal(
							<div className="numplate-consent-backdrop" data-numplate-control="LOOKUP_BACKDROP">
								<section className="numplate-consent-modal" role="dialog" aria-modal="true"
									aria-labelledby="numplate-consent-title">
									<h4 id="numplate-consent-title">번호판 조회 안내</h4>
									<p>번호 조회 후 5분이 지나면 오늘은 번호판 조회를 다시 할 수 없습니다. 동의하시겠습니까?</p>
									<label className="numplate-consent-check">
										<input type="checkbox" checked={lookupConsentChecked}
											onChange={event => setLookupConsentChecked(event.target.checked)} />
										<span>네, 동의합니다.</span>
									</label>
									<div className="numplate-consent-actions">
										<button type="button" className="no" onClick={closeLookupConsent}>아니오</button>
										<button type="button" className="yes" disabled={!lookupConsentChecked || loading}
											onClick={startSelection}>예</button>
									</div>
								</section>
							</div>, cardRef.current
						)}

						{showSelectionConfirm && selected && createPortal(
							<div className="numplate-consent-backdrop" data-numplate-control="SELECTION_BACKDROP">
								<section className="numplate-consent-modal" role="dialog" aria-modal="true"
									aria-labelledby="numplate-selection-confirm-title">
									<h4 id="numplate-selection-confirm-title">번호판 선택 확인</h4>
									<p><strong>{selected}</strong>를 선택하시겠습니까?</p>
									<div className="numplate-consent-actions">
										<button type="button" className="no"
											data-numplate-control="SELECTION_CANCEL" onClick={() => { setShowSelectionConfirm(false); recordAction('CONFIRM_CANCEL'); }}>취소</button>
										<button type="button" className="yes" disabled={loading} onClick={confirm}>확인</button>
									</div>
								</section>
							</div>, cardRef.current
						)}
                    </>
                ) : (
                    <div className="numplate-empty-state" role="alert">
                        {loading ? '번호판 정보를 불러오고 있습니다.' : message}
                    </div>
                )}
                {/* 모바일 내용 축소의 영향을 받지 않도록 오류제출 팝업은 카드에 직접 표시한다. */}
                {showErrorReport && createPortal(
                    <div className="numplate-consent-backdrop" data-numplate-report-ignore="true">
                        <section className="numplate-consent-modal numplate-report-modal" role="dialog" aria-modal="true"
                            aria-labelledby="numplate-error-report-title">
                            <h4 id="numplate-error-report-title">오류 제출</h4>
                            <p>현재 화면이 함께 캡쳐되어 전달됩니다. 발생하신 오류 내용을 입력해 주세요.</p>
                            <div className="numplate-report-fields">
                                <label className="numplate-report-field">
                                    <span>어떤 현상인가요?</span>
                                    <textarea rows={2} maxLength={300} value={reportSymptom}
                                        onChange={event => setReportSymptom(event.target.value)} />
                                </label>
                                <label className="numplate-report-field">
                                    <span>어떤 기능이 동작하지 않나요?</span>
                                    <input type="text" maxLength={300} value={reportFeature}
                                        onChange={event => setReportFeature(event.target.value)} />
                                </label>
                                <label className="numplate-report-field">
                                    <span>어떤 번호를 선택하려 하셨나요?</span>
                                    <input type="text" maxLength={20} value={reportCarNo}
                                        onChange={event => setReportCarNo(event.target.value)} />
                                </label>
                            </div>
                            {reportErrorMsg && <p className="numplate-customer-message" role="alert">{reportErrorMsg}</p>}
                            <div className="numplate-consent-actions">
                                <button type="button" className="no" disabled={reportSubmitting}
                                    onClick={() => setShowErrorReport(false)}>취소</button>
                                <button type="button" className="yes" disabled={reportSubmitting} onClick={submitErrorReport}>
                                    {reportSubmitting ? '제출 중' : '제출'}
                                </button>
                            </div>
                        </section>
                    </div>, cardRef.current
                )}
                {showReportSuccess && createPortal(
                    <div className="numplate-consent-backdrop" data-numplate-report-ignore="true">
                        <section className="numplate-consent-modal" role="dialog" aria-modal="true"
                            aria-labelledby="numplate-report-success-title">
                            <h4 id="numplate-report-success-title">오류 접수 완료</h4>
                            <p>오류 제출이 완료 되었습니다.<br />담당자에게 전달하여 신속하게 처리해드리도록 하겠습니다.</p>
                            <div className="numplate-consent-actions" style={{ gridTemplateColumns: '1fr' }}>
                                <button type="button" className="yes" onClick={() => setShowReportSuccess(false)}>확인</button>
                            </div>
                        </section>
                    </div>, cardRef.current
                )}
                </div>
            </div>
        </div>
    );
};

export default WaNewcarNumplateSelect;

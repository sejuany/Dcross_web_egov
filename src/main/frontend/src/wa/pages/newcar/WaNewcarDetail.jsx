import  React, {useRef, useState} from 'react';
import { createPortal } from 'react-dom';

import axios from 'axios';
import { CalendarDays, CarFront, Download, Eye, EyeOff, FileText, History, LoaderCircle, Mail, Printer, UserRound, Search, X } from 'lucide-react';
import { gf, log, mapData, toast } from '../../../utils/utils';
import { useNavigate, useSearchParams } from 'react-router-dom';

import '../../../components/common/CommonPopup.css';
import AddressSearch from '../common/AddressSearch';
import RegistrationEmailDomainSelect from './RegistrationEmailDomainSelect';
import NumplateDisplayHistory from './NumplateDisplayHistory';
import '../../styles/WaNewcarDetail.css';
// 첨부서류 모달
import WaNewcarAttachModal from './WaNewcarAttachModal';
import WaTaxReceiptModal from './WaTaxReceiptModal';
import { registrationMailAddresses, registrationPaperUrl } from './registrationMail';

// 결제관리 코드명 변환
const paymentInfo = {
    ACQ:   { order: 1, name: '취득세' },
    UREG:  { order: 2, name: '등록면허세' },
    INJI:  { order: 3, name: '인지세' },
    STAMP: { order: 4, name: '증지대' },
    BOND:  { order: 5, name: '채권' },
    BFEE:  { order: 6, name: '채권취급수수료' },
    FEE:   { order: 7, name: '등록수수료' },
    TNUM:  { order: 8, name: '번호판대' },
    SPARE:  { order: 9, name: '취득세 카드납부 ' },
    UNUM: { order: 10, name: '입금 합계' }
};

const RECEIPT_ALLOWED_PROC_ST = new Set(['J_REQ', 'J_ING', 'J_END', 'END', 'J_WTX']);

// 결제정보 행 스타일
const getPaymentRowClass = (payKd) => {

    if (['BFEE', 'FEE', 'TNUM'].includes(payKd)) {
        return 'payment-gray';
    }

    if (['UNUM', 'SPARE'].includes(payKd)) {
        return 'payment-blue';
    }

    return '';
};

const MaskedRegNo = ({ value }) => {
    const [visible, setVisible] = useState(false);
    const formatted = gf.formatRegNo(value);

    if (!formatted) return '-';

    return (
        <span className="wa-detail-masked">
            <span>{visible ? formatted : `${formatted.slice(0, 8)}${'*'.repeat(Math.max(formatted.length - 8, 0))}`}</span>
            {formatted.length > 8 && (
                <button
                    type="button"
                    aria-label={visible ? '등록번호 숨기기' : '등록번호 보기'}
                    aria-pressed={visible}
                    onClick={() => setVisible(current => !current)}
                >
                    {visible ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
            )}
        </span>
    );
};

const WaNewcarDetail = ({
	embedded = false,
    dsService,
    dsNewCar,
    dsOwnerInfo,
    dsOwnerInfo1,
    dsPaymentList,
    dsCarNoDetach,
    dsCompanyInfo,
    dsWorkCp,
    dsUserInfo,
	dsTaxReceipt,
	saveProcess,
	setDsCarNoDetach,
	dsBaseList,
	onClose,
	dsPR_ST,
	dsFUEL,
	dsNUMGB,
	dsDLVGB,
	dsBANK,
	dsNTTCD,
	dsNTTGR,
	emailDomainOptions = [],
	carpScanYn,
	carpMailYn
}) => {
	// 첨부서류 모달
	const [attachModalOpen, setAttachModalOpen] = useState(false);
	const [receiptModalOpen, setReceiptModalOpen] = useState(false);
	const [searchParams] = useSearchParams();
	const navigate = useNavigate();
	const [isCancelRequested, setIsCancelRequested] = useState(false);
	const [certificatePreviewUrl, setCertificatePreviewUrl] = useState(null);
	const [mailSending, setMailSending] = useState(false);
	const [mailModal, setMailModal] = useState({ open: false, error: '' });
	const [selectedMailOption, setSelectedMailOption] = useState('0');
	const [directMail, setDirectMail] = useState('');
	const [directMailDomain, setDirectMailDomain] = useState('');
	const [directMailDomainOption, setDirectMailDomainOption] = useState('');
	const directMailInputRef = useRef(null);
	const [deliveryAddressModalOpen, setDeliveryAddressModalOpen] = useState(false);
	const [confirmedDeliveryAddress, setConfirmedDeliveryAddress] = useState(null);
	const [deliveryAddressDraft, setDeliveryAddressDraft] = useState({});
	const [deliveryAddressSaving, setDeliveryAddressSaving] = useState(false);
	const [deliveryAddressError, setDeliveryAddressError] = useState('');
	const deliveryAddressButtonRef = useRef(null);
	const [actionHistoryModal, setActionHistoryModal] = useState({
		open: false,
		tab: 'history',
		loading: false,
		error: '',
		rows: [],
		imageError: false
	});
	const [reportImageErrors, setReportImageErrors] = useState({});

	const NUMPLATE_ACTION_LABELS = {
		NUMBER_CLICK: '번호 선택',
		CONFIRM_OPEN: '확인창 열림',
		CONFIRM_CANCEL: '확인창 취소',
		CONFIRM_REQUEST: '확정 요청',
		CONFIRM_SUCCESS: '확정 성공',
		CONFIRM_FAILURE: '확정 실패'
	};

	const handleOpenActionHistory = async () => {
		setReportImageErrors({});
		if (!dsService?.SERVICE_ID) {
			setActionHistoryModal({ open: true, tab: 'history', loading: false, error: '', rows: [], imageError: false });
			return;
		}
		setActionHistoryModal({ open: true, tab: 'history', loading: true, error: '', rows: [], imageError: false });
		try {
			const { data } = await axios.get('/api/newcar/numplate-selection/actions', {
				params: { serviceId: dsService.SERVICE_ID }
			});
			setActionHistoryModal(prev => ({
				...prev,
				loading: false,
				error: '',
				rows: Array.isArray(data?.list) ? data.list : [],
				imageError: false
			}));
		} catch (e) {
			setActionHistoryModal(prev => ({
				...prev,
				loading: false,
				error: e.response?.data?.message || '이력을 불러오지 못했습니다.',
				rows: [],
				imageError: false
			}));
		}
	};

	const closeActionHistoryModal = () => {
		setReportImageErrors({});
		setActionHistoryModal(prev => ({ ...prev, open: false }));
	};

	const actionHistoryRows = actionHistoryModal.rows.filter(row => row.EVENT_CD !== 'ERROR_REPORT');
	const errorReportRows = actionHistoryModal.rows.filter(row => row.EVENT_CD === 'ERROR_REPORT');
	const [mailRequested, setMailRequested] = useState(false);
	const certificatePreviewFrame = useRef(null);
	const serviceId = searchParams.get('serviceId');
	// 전체 로딩중
		const [templateDownloading, setTemplateDownloading] = useState(false);

	const handleClose = () => {
		if (onClose) {
			onClose();
			return;
		}

		navigate('/wa/newcar-status');
	};
	
	// 영수증
	const handleReceipt = () => {
		const procSt = String(dsService?.PROC_ST || '').trim().toUpperCase();

		if (!RECEIPT_ALLOWED_PROC_ST.has(procSt)) {
			gf.alert('취득세 부과 및 채권처리 후 영수증 확인이 가능합니다.');
			return;
		}

		window.open(
		    `/wa/newcar/receipt/${dsService.SERVICE_ID}`,
		    'paymentReceipt',
		    'width=1000,height=1200,left=200,top=50,resizable=yes,scrollbars=yes'
		);
	};
	console.log(dsPaymentList);
	// 결제정보 정렬
	const detailPaymentList = dsPaymentList.filter(item => dsNewCar.CARD_YN === 'Y' || item.PAY_KD !== 'SPARE').map(item => {
	    if (item.PAY_KD === 'SPARE') {
	        return {
	            ...item,
	            PAY_AMT: dsPaymentList.find(v => v.PAY_KD === 'ACQ')?.PAY_AMT ?? 0,
	            PRE_PAY_AMT: dsPaymentList.find(v => v.PAY_KD === 'ACQ')?.PRE_PAY_AMT ?? 0,
	        };
	    }

		if (item.PAY_KD === 'UNUM') {
		    const paymentList =
		        dsNewCar.CARD_YN === 'Y'
		            ? dsPaymentList.filter(v => v.PAY_KD !== 'ACQ')
		            : dsPaymentList;

		    const { totalPayAmt, totalPrePayAmt } = paymentList.reduce(
		        (acc, v) => {
		            acc.totalPayAmt += Number(v.PAY_AMT || 0);
		            acc.totalPrePayAmt += Number(v.PRE_PAY_AMT || 0);
		            return acc;
		        },
		        {
		            totalPayAmt: 0,
		            totalPrePayAmt: 0,
		        }
		    );

		    return {
		        ...item,
		        PAY_AMT: totalPayAmt,
		        PRE_PAY_AMT: totalPrePayAmt,
		    };
		}

	    return item;
	}).sort(
	    (a, b) =>
	        (paymentInfo[a.PAY_KD]?.order ?? 999) -
	        (paymentInfo[b.PAY_KD]?.order ?? 999)
	);
	
	const taxReciptNm =
		    dsTaxReceipt?.GUBUN === 'TAX'
		        ? '세금계산서'
		        : dsTaxReceipt?.GUBUN === 'CASH'
		            ? '현금영수증'
		            : '없음';
					
	const ownerType =
		    dsNewCar.PROC_CD === 'C'
		            ? 'C'
			   : dsNewCar.TASK_CD === 'LEASE'
			        ? 'L'
			            : dsNewCar.REG_GB === 'R' || dsNewCar.REG_GB === 'F'
			                ? 'R'
								: dsNewCar.REG_GB === 'B'
								? 'B'
				               		 : '';
	
	const handleDeliverySearch = () => {
	    const ETC5 = (dsCarNoDetach?.ETC5 || '').replace(/-/g, '');

	    if (!ETC5) {
	        gf.alert('등기번호가 없습니다.');
	        return;
	    }

	    window.open(
	        `https://service.epost.go.kr/trace.RetrieveDomRigiTraceList.comm?sid1=${ETC5}&displayHeader=N`,
	        '_blank'
	    );
	};
	
	const showAttachButton =
	    dsNewCar.REG_GB === 'F' || // 외국인
	    Number(dsNewCar.RATIO_NO) !== 100 || // 공동소유자 있는 경우
	    dsNewCar.NTAX_TRGET_CD !== '00'; // 비과세 대상자
		
	const handleOpenAttachModal = () => {
		console.log('클릭', showAttachButton, dsNewCar);
	    if (!showAttachButton) {
	        gf.alert('서류 확인 대상건이 아닙니다.');
	        return;
	    }

	    setAttachModalOpen(true);
	};
	
	const handleReceiptInfo = () => {
	    if (taxReciptNm === '없음') {
	        gf.alert('수수료 증빙 정보가 없습니다.');
	        return;
	    }

	    setReceiptModalOpen(true);
	};
	
	const closeCertificatePreview = () => {
		if (certificatePreviewUrl) {
			window.URL.revokeObjectURL(certificatePreviewUrl);
		}
		setCertificatePreviewUrl(null);
	};

	const closeMailModal = () => {
		if (!mailSending) setMailModal({ open: false, error: '' });
	};

	const closeDeliveryAddressModal = () => {
		setDeliveryAddressModalOpen(false);
		deliveryAddressButtonRef.current?.focus();
	};

	const deliveryAddress = confirmedDeliveryAddress && confirmedDeliveryAddress.SERVICE_ID === dsService.SERVICE_ID
		? confirmedDeliveryAddress
		: dsNewCar;

	const deliveryAddressDeadline = Date.parse(`${dsNewCar.REGIST_DATE}T24:00:00+09:00`);
	const [showDeliveryAddressEdit, setShowDeliveryAddressEdit] = useState(false);
	React.useEffect(() => {
		let timer;
		const updateVisibility = () => {
			const remaining = deliveryAddressDeadline - Date.now();
			setShowDeliveryAddressEdit(remaining > 0);
			if (remaining > 0) {
				timer = setTimeout(updateVisibility, Math.min(remaining, 2_147_483_647));
			}
		};
		updateVisibility();
		return () => clearTimeout(timer);
	}, [deliveryAddressDeadline]);

	const openDeliveryAddressModal = () => {
		setDeliveryAddressDraft({
			CARP_ADDRESS: deliveryAddress.CARP_ADDRESS ?? '',
			CARP_ADDRESS_DT: deliveryAddress.CARP_ADDRESS_DT ?? '',
			CARP_POST_NO: deliveryAddress.CARP_POST_NO ?? ''
		});
		setDeliveryAddressError('');
		setDeliveryAddressModalOpen(true);
	};

	const changeDeliveryAddress = ({ target: { name, value } }) => {
		setDeliveryAddressDraft(current => ({
			...current,
			[name]: value,
			CARP_POST_NO: name === 'CARP_ADDRESS' ? '' : current.CARP_POST_NO
		}));
	};

	const confirmDeliveryAddress = async event => {
		event.preventDefault();
		event.stopPropagation();
		if (deliveryAddressSaving) return;

		// AddressSearch는 한글 입력을 지연 반영하므로 제출 시점의 실제 입력값을 읽는다.
		const fields = new FormData(event.currentTarget);
		const address = {
			CARP_ADDRESS: fields.get('CARP_ADDRESS').trim(),
			CARP_ADDRESS_DT: fields.get('CARP_ADDRESS_DT').trim(),
			CARP_POST_NO: fields.get('CARP_POST_NO').trim()
		};
		if (!address.CARP_ADDRESS || !address.CARP_POST_NO) {
			setDeliveryAddressError('주소 검색 결과에서 수령지를 선택해 주세요.');
			return;
		}

		setDeliveryAddressSaving(true);
		setDeliveryAddressError('');
		try {
			const addressText = [address.CARP_ADDRESS, address.CARP_ADDRESS_DT].filter(Boolean).join(' ');
			if (!await gf.confirm(`등록증 배송지 정보를 (${addressText}) 입력하시겠습니까?`,
				'등록증 배송지 확인', { okText: '확인', cancelText: '취소' })) return;
			await axios.post(`/api/newcar/wa/registration-delivery-address/${encodeURIComponent(dsService.SERVICE_ID)}`, address);
			setConfirmedDeliveryAddress({ SERVICE_ID: dsService.SERVICE_ID, ...address });
			closeDeliveryAddressModal();
		} catch (error) {
			setDeliveryAddressError(error.response?.data?.message || '등록증 수령지를 저장하지 못했습니다.');
		} finally {
			setDeliveryAddressSaving(false);
		}
	};

	const handleRegistrationMail = async () => {
		if (mailSending) return;
		// 저장된 주소 또는 직접 입력한 주소 중 라디오로 선택한 한 곳에만 수동발송한다.
		const recipient = selectedMailOption === 'CUSTOM'
			? `${directMail.trim()}@${directMailDomain.trim()}` : storedMailAddresses[Number(selectedMailOption)] || '';

		if (!dsService.JUDGE_DT || !dsNewCar.CAR_NO) {
			setMailModal({ open: true, error: '등록증이 아직 올라오지 않았습니다.' });
			return;
		}
		if (!recipient || (selectedMailOption === 'CUSTOM' && (recipient.length > 254
			|| !/^[\x21-\x7e]+$/.test(recipient) || !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(recipient)))) {
			setMailModal({ open: true, error: '이메일 주소를 확인해주세요.' });
			return;
		}

		setMailSending(true);
		setMailModal({ open: true, error: '' });
		try {
			// 수신주소 최종 확인에서 동의한 뒤 등록증 확인과 발송 요청을 진행한다.
			if (!await gf.confirm(`'${recipient}'으로 전송하시겠습니까?`, '메일 발송 확인', { okText: '네', cancelText: '아니오' })) return;
			// 파일을 내려받지 않고 등록증 존재 여부만 먼저 확인한다.
			await axios.head(registrationPaperUrl(dsService.JUDGE_DT, dsNewCar.CAR_NO));
			await axios.post(`/api/newcar/registration-mail/${encodeURIComponent(dsService.SERVICE_ID)}`, { RECIPIENT: recipient });
			setMailRequested(true);
			setMailModal({ open: false, error: '' });
			gf.alert('등록증 메일 발송을 요청했습니다.');
		} catch (error) {
			if (error.response?.status === 404) {
				setMailModal({ open: true, error: '등록증이 아직 올라오지 않았습니다.' });
				return;
			}
			setMailModal({ open: true, error: error.response?.data?.message || '메일 발송 요청 중 오류가 발생했습니다.' });
		} finally {
			setMailSending(false);
		}
	};

	const downloadCertificate = () => {
		if (!certificatePreviewUrl) return;

		const link = document.createElement('a');
		link.href = certificatePreviewUrl;
		link.download = `${dsNewCar.CAR_NO}.pdf`;
		link.click();
	};

	const printCertificate = () => {
		const previewWindow = certificatePreviewFrame.current?.contentWindow;

		if (!previewWindow) {
			gf.alert('등록증 미리보기를 불러오는 중입니다. 잠시 후 다시 시도해 주세요.');
			return;
		}

		previewWindow.focus();
		previewWindow.print();
	};

	// 등록증
	const handleRegistCert = async () => {
	    try {
			
			if (!dsService.JUDGE_DT) {
		        gf.alert("등록이 완료되면 등록증 다운로드가 가능합니다.");
		        return;
		    }
			
			const judgeDate = new Date(dsService.JUDGE_DT);
			const today = new Date();

			// 시간 제거 (날짜만 비교)
			judgeDate.setHours(0, 0, 0, 0);
			today.setHours(0, 0, 0, 0);

			// 날짜 차이 계산
			const diffDays = Math.floor((today - judgeDate) / (1000 * 60 * 60 * 24));

			if (diffDays > 7) {
			    gf.alert("등록일로부터 7일까지만 등록증 다운로드가 가능합니다.");
			    return;
			}
			
			// 로딩 시작
			setTemplateDownloading(true);

			// 로컬에서는 로딩 화면 확인을 위해 1초 지연
			if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
			    await new Promise(resolve => setTimeout(resolve, 1000));
			}
				
	        const response = await axios.get(
	            registrationPaperUrl(dsService.JUDGE_DT, dsNewCar.CAR_NO),
	            {
	                responseType: 'blob'
	            }
	        );

	        setCertificatePreviewUrl(window.URL.createObjectURL(response.data));

	    } catch (error) {
	        if (error.response?.status === 404) {
	            gf.alert('해당 등록증 파일을 찾을 수 없습니다.');
	            return;
	        }

	        gf.alert('등록증 미리보기를 불러오는 중 오류가 발생했습니다.');
	    }
		finally {
		   // 로딩 종료
		   setTemplateDownloading(false);
	   }
	};
	
	
	const handleCancel = async () => {
		if (isCancelRequested) return;
		const ok = await gf.confirm("등록을 취소하시겠습니까?");

		if (!ok) return;
		
		// 등록취소 알림 띄우기
		try {
			
			await axios.post("/api/newcar/cancel", {
			    SERVICE_ID: dsService.SERVICE_ID,
				PROC_ST: 'W_RET',
				JUDGE_ST: 'W_RET',
				CONTENT_TX: "[신차사업] 등록 취소!! 관청에 확인 필요",
	            GUBUN: "2"
			});
			
			// 등록취소 요청 상태 저장
	        setIsCancelRequested(true);

	        gf.alert("등록 취소 요청이 완료되었습니다.");

	        // 필요 시 화면 닫기
	        // onClose();

	    } catch (error) {
	        console.error(error);
	        gf.alert("등록 취소 중 오류가 발생했습니다.");
	    }
	};
	
	const carName = String(dsNewCar.CAR_NM ?? '').trim();
	const carPackage = String(dsNewCar.CAR_PACKAGE ?? '').trim();
	// 리스 조건과 쉼표 유무에 따라 상세 표시 및 수동발송 선택 목록을 구성한다.
	const mailAddresses = registrationMailAddresses(dsNewCar);
	const storedMailAddresses = mailAddresses.filter(Boolean);
	const showLeaseMail = mailAddresses.length > 1;
	const [primaryCarpMail = '', leaseCarpMail = ''] = mailAddresses;

	const displayCarName = carName && carPackage.toUpperCase().includes('PERFORMANCE') && !carName.toUpperCase().includes('PERFORMANCE')
	        ? `${carName} Performance` : carName;
					
    return (
		<div className="wa-request-page">

			<div className={`wa-request-card detail${embedded ? ' embedded' : ''}`}>
				<div className="marginBox-b10">
					<button
						type="button"
						className="wa-detail-top-close"
						onClick={handleClose}
						aria-label="상세 화면 닫기"
					>
						<X size={20} aria-hidden="true" />
					</button>
				</div>
	
				{/* 처리상태 / 반려사유 */}
				<div className="wa-detail-header">
	
				    <div className="wa-detail-status">
				        <span className="wa-detail-type">
				            {dsNewCar.PROC_CD === 'C'
							? '이용자명의리스'
								:dsNewCar.REG_GB === 'R' || dsNewCar.REG_GB === 'F'
			                	? '개인'
			                		: dsNewCar.TASK_CD === 'LEASE'
		                    		? '리스'
										: dsNewCar.REG_GB === 'B'
									    ? '법인'
			                   				 : ''}
				        </span>
						
				        <span>처리상태</span>
		                <span className="wa-detail-arrow">&gt;</span>
		                <span>{dsPR_ST?.find(item => item.CODE_ID === dsService.PROC_ST)?.CODE_NM ?? ''}</span>
				    </div>
	
				    {dsService.PROC_ST === 'RET' && (
				        <div className="wa-detail-reason">
				            <span className="wa-detail-label">반려 사유 :</span>
				            <span>{dsService.RETURN_TX}</span>
				        </div>
				    )}
	
				</div>
				

				{/* 차량 정보 */}
				<div className="simple-summary detail">

					<div className="summary-item">
						<div className="summary-icon">
							<FileText size={16} />
						</div>

						<div>
							<div className="summary-label">주문번호</div>
							<div className="summary-value">
								{dsService.LINK_ID || '-'}
							</div>
						</div>
					</div>

					<div className="summary-item">
						<div className="summary-icon">
							<CarFront size={16} />
						</div>

						<div>
							<div className="summary-label">차대번호</div>
							<div className="summary-value">
								{dsNewCar.CARID_NO || '-'}
							</div>
						</div>
					</div>

					<div className="summary-item">
						<div className="summary-icon">
							<UserRound size={16} />
						</div>

						<div>
							<div className="summary-label">계약자명</div>
							<div className="summary-value">
								{dsNewCar.OWNER_NM || '-'}
							</div>
						</div>
					</div>

					<div className="summary-item">
						<div className="summary-icon">
							<CalendarDays size={16} />
						</div>

						<div>
							<div className="summary-label">등록 예정일</div>
							<div className="summary-value">
								{dsNewCar.REGIST_DATE || '-'}
							</div>
						</div>
					</div>

				</div>

				{/* 소유자 정보 */}
				<div className="wa-detail-box">

				    <div className="wa-detail-grid two">

				        <div className="wa-detail-col">
							{/* 개인 */}
						    {ownerType === 'R' && (
								<>
					            <div className="wa-detail-row">
					                <span className="wa-detail-name">대표소유자명</span>
					                <span>{dsNewCar.OWNER_NM || '-'}</span>
					            </div>
	
			            <div className="wa-detail-row">
			                <span className="wa-detail-name">등록번호</span>
			                <MaskedRegNo value={dsNewCar.REG_NO} />
			            </div>
	
					            <div className="wa-detail-row">
					                <span className="wa-detail-name">등본상 주소</span>
					                <span>
					                    {`${dsNewCar.BASE_ADDRESS || ''} ${dsNewCar.BASE_ADDRESS_DT || ''}`}
					                </span>
					            </div>
	
					            <div className="wa-detail-row">
					                <span className="wa-detail-name">대표소유비율</span>
					                <span>{dsNewCar.RATIO_NO || '-'}%</span>
					            </div>
	
			            <div className="wa-detail-row">
			                <span className="wa-detail-name">휴대폰번호</span>
			                <span>{gf.formatPhoneNo(dsNewCar.MPHONE_NO) || '-'}</span>
			            </div>
								</>
							)}
							
							{/* 법인 */}
							{ownerType === 'B' && (
								<>
								<div className="wa-detail-row">
					                <span className="wa-detail-name">대표소유자 상호명</span>
					                <span>{dsNewCar.OWNER_NM || '-'}</span>
					            </div>

			            <div className="wa-detail-row">
			                <span className="wa-detail-name">법인등록번호</span>
			                <span>{gf.formatRegNo(dsNewCar.REG_NO) || '-'}</span>
			            </div>

			            <div className="wa-detail-row">
			                <span className="wa-detail-name">사업자등록번호</span>
			                <span>{dsNewCar.BIZ_NO ? gf.mask(dsNewCar.BIZ_NO, 'BIZNO') : '-'}</span>
			            </div>

			            <div className="wa-detail-row">
			                <span className="wa-detail-name">휴대폰번호</span>
			                <span>{gf.formatPhoneNo(dsNewCar.MPHONE_NO) || '-'}</span>
			            </div>

					            <div className="wa-detail-row">
					                <span className="wa-detail-name">본점 소재지</span>
					                <span>
					                    {`${dsNewCar.ADDRESS || ''} ${dsNewCar.ADDRESS_DT || ''}`}
					                </span>
					            </div>

					            <div className="wa-detail-row">
					                <span className="wa-detail-name">사업장 주소</span>
					                <span>
					                    {`${dsNewCar.BASE_ADDRESS || ''} ${dsNewCar.BASE_ADDRESS_DT || ''}`}
					                </span>
					            </div>
								</>
							)}
							
							{/* 리스 */}
							{ownerType === 'L' && (
								<>
								<div className="wa-detail-row">
					                <span className="wa-detail-name">리스사명</span>
    								<span>{(dsBaseList
										        ?.find(item => String(item.BASE_ID) === String(dsNewCar.BASE_BRANCH_ID))
										        ?.BASE_NM ?? ''
										    ).replace(/\((본점|창원)\)$/, '')}</span>
					            </div>
								<div className="wa-detail-row">
					                <span className="wa-detail-name">리스 계약자명</span>
					                <span>{dsOwnerInfo.DEBTOR_NM || '-'}</span>
					            </div>
			            <div className="wa-detail-row">
			                <span className="wa-detail-name">리스 계약자 등록번호</span>
			                <span>{dsOwnerInfo.DEBTOR_GB === 'B'
						            ? (dsOwnerInfo.DEBTOR_BIZ_NO ? gf.mask(dsOwnerInfo.DEBTOR_BIZ_NO, 'BIZNO') : '-')
						            : <MaskedRegNo value={dsOwnerInfo.DEBTOR_REG_NO} />}</span>
			            </div>
			            <div className="wa-detail-row">
			                <span className="wa-detail-name">리스 계약자 휴대폰번호</span>
			                <span>{gf.formatPhoneNo(dsOwnerInfo.DEBTOR_TEL_NO) || '-'}</span>
			            </div>
								</>
							)}

							{/* 이용자명의리스 */}
							{ownerType === 'C' && (
								<>
								<div className="wa-detail-row">
					                <span className="wa-detail-name">리스사명</span>
					                <span>{dsBaseList?.find(item => String(item.BASE_ID) === String(dsNewCar.BASE_BRANCH_ID))?.BASE_NM || '-'}</span>
					            </div>
								<div className="wa-detail-row">
					                <span className="wa-detail-name">리스 종료일</span>
					                <span>{dsNewCar.IMSIGV_DT || '-'}</span>
					            </div>
								<div className="wa-detail-row">
					                <span className="wa-detail-name">대표 소유자명</span>
					                <span>{dsNewCar.OWNER_NM || '-'}</span>
					            </div>
			            <div className="wa-detail-row">
			                <span className="wa-detail-name">등록번호</span>
			                {dsNewCar.REG_GB === 'B'
								? <span>{gf.formatRegNo(dsNewCar.REG_NO) || '-'}</span>
								: <MaskedRegNo value={dsNewCar.REG_NO} />}
			            </div>
			            <div className="wa-detail-row">
			                <span className="wa-detail-name">휴대폰번호</span>
			                <span>{gf.formatPhoneNo(dsNewCar.MPHONE_NO) || '-'}</span>
			            </div>
								<div className="wa-detail-row">
					                <span className="wa-detail-name">등본상 주소/본점소재지</span>
					                <span>
					                    {`${dsNewCar.ADDRESS || ''} ${dsNewCar.ADDRESS_DT || ''}`}
					                </span>
					            </div>

					            <div className="wa-detail-row">
					                <span className="wa-detail-name">사용본거지(법인)</span>
					                <span>
					                    {`${dsNewCar.BASE_ADDRESS || ''} ${dsNewCar.BASE_ADDRESS_DT || ''}`}
					                </span>
					            </div>
								</>
							)}
				        </div>
						
						{/* 공동소유자 */}
				        {Number(dsNewCar.RATIO_NO) !== 100 && dsOwnerInfo && Number(dsOwnerInfo.DEBTOR_RATIO) !== 0 && (
					        <div className="wa-detail-col">
	
					            <div className="wa-detail-row">
					                <span className="wa-detail-name">공동소유자명</span>
					                <span>{dsOwnerInfo.DEBTOR_NM || '-'}</span>
					            </div>
	
			            <div className="wa-detail-row">
			                <span className="wa-detail-name">등록번호</span>
			                {dsOwnerInfo.DEBTOR_GB === 'C'
								? <span>{dsOwnerInfo.DEBTOR_BIZ_NO ? gf.mask(dsOwnerInfo.DEBTOR_BIZ_NO, 'BIZNO') : '-'}</span>
								: <MaskedRegNo value={dsOwnerInfo.DEBTOR_REG_NO} />}
			            </div>
	
					            <div className="wa-detail-row">
					                <span className="wa-detail-name">등본상 주소</span>
					                <span>
					                    {`${dsOwnerInfo.DEBTOR_ADDR || ''} ${dsOwnerInfo.DEBTOR_ADDR_DT || ''}`}
					                </span>
					            </div>
	
					            <div className="wa-detail-row">
					                <span className="wa-detail-name">공동소유비율</span>
					                <span>{dsOwnerInfo.DEBTOR_RATIO || '-'}%</span>
					            </div>
	
					        </div>
						)}

				    </div>

				</div>
				
				{/* 자동차 제원 */}
				<div className="wa-detail-box">

				    <div className="wa-detail-grid two">

				        <div className="wa-detail-col">

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">공급가액</span>
				                <span>{dsNewCar.BUY_AMT ? `${gf.formatAmount(dsNewCar.BUY_AMT)} 원` : '-'}</span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">차량명</span>
				                <span>{displayCarName || '-'} </span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">차종</span>
				                <span>{dsNewCar.CAR_KD || '-'}</span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">배기량</span>
				                <span>{dsNewCar.CAR_CC ? `${dsNewCar.CAR_CC} cc` : '-'}</span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">승차정원</span>
				                <span>{dsNewCar.GETIN_NO ? `${dsNewCar.GETIN_NO} 인승` : '-'}</span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">사용연료</span>
				                <span>{dsFUEL?.find(item => item.CODE_ID === dsNewCar.FUEL_CD)?.CODE_NM ?? '-'}</span>
				            </div>

				        </div>

				        <div className="wa-detail-col">
				            <div className="wa-detail-row">
				                <span className="wa-detail-name">형식명</span>
				                <span>{dsNewCar.COLOR_GB || '-'}</span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">원동기형식명</span>
				                <span>{dsNewCar.FM_NM || '-'}</span>
				            </div>

				        </div>

				    </div>

				</div>
				
				{/* 자동차 정보 */}
				<div className="wa-detail-box">
				    <div className="wa-detail-info">
				        <div className="wa-detail-left">

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">다목적 차량 여부</span>
				                <span>{dsNewCar.VH_TY_CD === '3' ? '해당' : '미해당'}</span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">번호판 종류</span>
				                <span>
									{
							            dsNUMGB
							                ?.find(item => item.CODE_ID === dsNewCar.NUMPLATE_GB)
							                ?.CODE_NM
							                ?.replace('긴', '페인트') ?? ''
							        }
								</span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">선택 번호</span>
				                <span>{dsNewCar.REQ_CAR_NO || '-'}</span>
				            </div>

				            <div className="wa-detail-row">
				                <span className="wa-detail-name">SPACE</span>
				                <span>{dsDLVGB?.find(item => item.CODE_ID === dsCarNoDetach.DELIVERY_GB)?.CODE_NM ?? '-'}</span>
				            </div>
							
							<div className="wa-detail-row">
				                <span className="wa-detail-name">등록증 수령지</span>
				                <span>
									{`${deliveryAddress.CARP_ADDRESS || ''} ${deliveryAddress.CARP_ADDRESS_DT || ''}`}
								</span>
								
				            </div>
						</div>
							<div className="wa-detail-right">
								<button type="button" className="wa-detail-delivery-btn" onClick={handleDeliverySearch}>
							    	<Search size={20} strokeWidth={2.5} />
					                <span>등록서류 현황</span>
					            </button>
								<button type="button" className="wa-detail-delivery-btn" onClick={handleOpenActionHistory}>
									<History size={18} strokeWidth={2.3} />
									<span>번호판선택이력</span>
								</button>
								{showDeliveryAddressEdit && (
									<button type="button" className="wa-detail-delivery-btn" ref={deliveryAddressButtonRef}
										onClick={openDeliveryAddressModal} aria-haspopup="dialog">
										<span>등록증 수령지 수정</span>
									</button>
								)}
					        </div>
				    </div>
				</div>
				
				
				{/* 신규등록 정보 */}
				<div className="wa-detail-box">

				    <div className="wa-detail-row">
				        <span className="wa-detail-name">채권처리</span>
				        <span>{dsNewCar.BOND_DC === 'SELL' ? '매도' : '매입'}</span>
				    </div>

				    <div className="wa-detail-row">
				        <span className="wa-detail-name">감면여부</span>
				        <span>
						{dsNewCar.NTAX_TRGET_CD === '00' || dsNewCar.NTAX_TRGET_CD == null || dsNewCar.NTAX_TRGET_CD === ''
						  ? '비감면'
						  : '감면'}
						{' '}
						{dsNewCar.NTAX_TRGET_CD === '00'
						  ? ''
						  : dsNTTCD?.find(item => item.CODE_ID === dsNewCar.NTAX_TRGET_CD)?.CODE_NM ?? ''}
						{' '}
						{dsNewCar.NTAX_TRGET_GR_CD === '0'
						  ? ''
						  : dsNTTGR?.find(item => item.CODE_ID === dsNewCar.NTAX_TRGET_GR_CD)?.CODE_NM ?? ''}
				        </span>
				    </div>

				    <div className="wa-detail-row">
				        <span className="wa-detail-name">취득세 카드납부</span>

				        <span>
				            {dsNewCar.CARD_YN === 'Y' ? '선택' : '미선택'}
				        </span>
						{dsNewCar.CARD_YN === 'Y' && (
					        <span className="wa-detail-desc">
					            ※ 신규등록 당일 오후 3시까지 취득세를 납부해야 합니다.
					        </span>
						)}
				    </div>
					
					{dsNewCar.CARD_YN === 'Y' && (
					    <div className="wa-detail-row">
					        <span className="wa-detail-name">카드납부 금액</span>
					        <span>{Number(dsPaymentList?.find(item => item.PAY_KD === 'ACQ')?.PAY_AMT).toLocaleString() ?? '-'} 원</span>
					    </div>
					)}

				    <div className="wa-detail-row">
				        <span className="wa-detail-name">납부총액</span>

				        <span>
				            {gf.formatAmount(dsNewCar.TOTAL_AMT) || '-'} 원
				        </span>
						{dsNewCar.CARD_YN === 'Y' && (
					        <span className="wa-detail-desc">
					            ※ 취득세 제외한 등록비용
					        </span>
						)}
				    </div>

				    <div className="wa-detail-row">
				        <span className="wa-detail-name">결제자 연락처</span>
				        <span>{gf.formatPhoneNo(dsNewCar.PAY_HP_NO) || '-'}</span>
				    </div>

				    <div className="wa-detail-row">
				        <span className="wa-detail-name">수수료 증빙</span>
				        <span>{taxReciptNm}</span>
				    </div>
				    {carpMailYn === 'Y' && (
				        <div className="wa-detail-row wa-detail-mail-row">
				            <span className="wa-detail-name">등록증 이메일</span>
				            <span>{primaryCarpMail.trim() || '-'}</span>
				            <button
				                type="button"
				                className="wa-detail-delivery-btn wa-detail-mail-btn"
				                onClick={() => {
									// 주소가 한 개여도 수신자 선택 창을 먼저 연다.
									setSelectedMailOption(storedMailAddresses.length ? '0' : 'CUSTOM');
									setDirectMail('');
									setDirectMailDomain('');
									setDirectMailDomainOption('');
									setMailModal({ open: true, error: '' });
								}}
				                disabled={mailSending}
				            >
				                <Mail size={20} strokeWidth={2.5} />
				                <span>{mailSending ? '요청 중' : '메일 발송'}</span>
				            </button>
				        </div>
				    )}
				    {carpMailYn === 'Y' && showLeaseMail && (
				        <div className="wa-detail-row">
				            <span className="wa-detail-name">등록증 이메일(리스사)</span>
				            <span>{leaseCarpMail.trim() || '-'}</span>
				        </div>
				    )}

				    <div className="wa-detail-row">
				        <span className="wa-detail-name">환불정보</span>

				        <span>
				            {dsBANK?.find(item => item.CODE_ID === dsNewCar.RT_BANK_CD)?.CODE_NM ?? ''} {dsNewCar.RETURN_NO} {dsNewCar.RETURN_NM}
				        </span>
				    </div>
				</div>
				
				{/* 첨부서류 */}
				<div className="wa-detail-file-buttons">
				    <button
				        type="button"
				        className="wa-detail-file-btn"
				        onClick={handleOpenAttachModal}
				    >
				        첨부 서류 확인
				    </button>

				    <button
				        type="button"
				        className="wa-detail-file-btn"
				        onClick={handleReceiptInfo}
				    >
				        수수료 증빙 정보
				    </button>

				    <button
				        type="button"
				        className="wa-detail-file-btn"
				        onClick={handleReceipt}
				    >
				        영수증
				    </button>

				    {carpScanYn === 'Y' && <button
				        type="button"
				        className="wa-detail-file-btn"
				        onClick={handleRegistCert}
				    >
				        등록증
				    </button>}

				</div>
				
				{/* 결제 정보 */}
				<table className="wa-payment-table">
				    <thead>
				        <tr>
				            <th>결제종류</th>
				            <th>예상금액</th>
				            <th>최종금액</th>
				        </tr>
				    </thead>

				    <tbody>
				        {detailPaymentList.map(item => (
				            <tr key={item.PAY_KD} className={getPaymentRowClass(item.PAY_KD)}>
				                <td>{paymentInfo[item.PAY_KD]?.name}</td>
				                <td>{gf.formatAmount(item.PRE_PAY_AMT)}</td>
				                <td>{gf.formatAmount(item.PAY_AMT)}</td>
				            </tr>
				        ))}
				    </tbody>
				</table>
				
				{/* 하단 버튼 */}
				<div className="wa-detail-bottom-btns">
					<button
	                    type="button"
	                    className="wa-btn-primary"
	                    onClick={handleClose}
	                >
	                    닫기
	                </button>

				    <button
				        type="button"
				        className="wa-btn-secondary"
				        onClick={handleCancel}
						disabled={isCancelRequested}
				    >
				        {isCancelRequested ? "등록취소 요청완료" : "등록 취소"}
				    </button>
				</div>
				
				<WaNewcarAttachModal
				    open={attachModalOpen}
				    dsService={dsService}
				    dsNewCar={dsNewCar}
					dsOwnerInfo={dsOwnerInfo}
					dsUserInfo={dsUserInfo}
					dsCarNoDetach={dsCarNoDetach}
					setDsCarNoDetach={setDsCarNoDetach}
					saveProcess={saveProcess}
				    onClose={() => setAttachModalOpen(false)}
				/>
				
				<WaTaxReceiptModal
				    open={receiptModalOpen}
				    onClose={() => setReceiptModalOpen(false)}
				    dsTaxReceipt={dsTaxReceipt}
				    dsNewCar={dsNewCar}
				/>

				{certificatePreviewUrl && (
					<div className="wa-certificate-preview-backdrop" role="presentation" onMouseDown={closeCertificatePreview}>
						<section
							className="wa-certificate-preview-modal"
							role="dialog"
							aria-modal="true"
							aria-labelledby="certificate-preview-title"
							onMouseDown={event => event.stopPropagation()}
						>
							<header className="wa-certificate-preview-header">
								<h3 id="certificate-preview-title">자동차등록증</h3>
								<button type="button" onClick={closeCertificatePreview} aria-label="등록증 미리보기 닫기">
									<X size={20} aria-hidden="true" />
								</button>
							</header>
							<div className="wa-certificate-preview-actions">
								<button type="button" onClick={downloadCertificate}>
									<Download size={17} aria-hidden="true" />
									PDF 저장
								</button>
								<button type="button" onClick={printCertificate}>
									<Printer size={17} aria-hidden="true" />
									인쇄
								</button>
							</div>
							<iframe
								ref={certificatePreviewFrame}
								className="wa-certificate-preview-frame"
								title="자동차등록증 PDF 미리보기"
								src={certificatePreviewUrl}
							/>
						</section>
					</div>
				)}
				
			</div>
			
			{deliveryAddressModalOpen && createPortal(
				<div className="common-popup-overlay wa-registration-address-backdrop" onMouseDown={deliveryAddressSaving ? undefined : closeDeliveryAddressModal}>
					<form
						className="common-popup-box wa-registration-address-modal"
						role="dialog"
						aria-modal="true"
						aria-labelledby="wa-registration-address-title"
						aria-busy={deliveryAddressSaving}
						onSubmit={confirmDeliveryAddress}
						onMouseDown={event => event.stopPropagation()}
						onKeyDown={event => {
							if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
								event.stopPropagation();
								if (!deliveryAddressSaving) closeDeliveryAddressModal();
							}
						}}
					>
						<header className="common-popup-header">
							<strong id="wa-registration-address-title">등록증 수령지 수정</strong>
							<button type="button" className="wa-request-modal-close" onClick={closeDeliveryAddressModal} aria-label="수령지 수정 창 닫기" disabled={deliveryAddressSaving}>
								<X size={18} />
							</button>
						</header>
						<div className="common-popup-body wa-registration-address-fields">
							<fieldset className="wa-registration-address-editor" disabled={deliveryAddressSaving}>
								<AddressSearch
									addressLabel="등록증 수령지 주소"
									placeholder="건물, 지번 또는 도로명 검색"
									type="CARP_ADDRESS"
									detailName="CARP_ADDRESS_DT"
									postName="CARP_POST_NO"
									addressMaxLength={70}
									detailMaxLength={70}
									data={deliveryAddressDraft}
									handleChange={changeDeliveryAddress}
									onSelect={(_, result) => setDeliveryAddressDraft({
										CARP_ADDRESS: result.ADDR,
										CARP_ADDRESS_DT: '',
										CARP_POST_NO: result.POST_NO
									})}
									onClear={() => setDeliveryAddressDraft({})}
									confirmMissingDetail={false}
								/>
							</fieldset>
							{deliveryAddressError && <p className="wa-registration-address-error" role="alert">{deliveryAddressError}</p>}
						</div>
						<footer className="common-popup-footer">
							<button type="button" className="common-popup-btn wa-registration-address-close" onClick={closeDeliveryAddressModal} disabled={deliveryAddressSaving}>취소</button>
							<button type="submit" className="common-popup-btn ok" disabled={deliveryAddressSaving}>
								{deliveryAddressSaving ? '저장 중' : '확인'}
							</button>
						</footer>
					</form>
				</div>,
				document.body
			)}

			{mailModal.open && createPortal(
				<div className="common-popup-overlay wa-registration-mail-backdrop" role="presentation" onMouseDown={closeMailModal}>
					<section
						className="common-popup-box wa-registration-mail-modal"
						role="dialog"
						aria-modal="true"
						aria-labelledby="wa-registration-mail-title"
						aria-busy={mailSending}
						onMouseDown={event => event.stopPropagation()}
						onKeyDown={event => {
							if (event.key === 'Escape') {
								event.stopPropagation();
								closeMailModal();
							}
						}}
					>
						<header className="common-popup-header">
							<strong id="wa-registration-mail-title">등록증 메일 발송</strong>
							<button type="button" className="wa-request-modal-close" onClick={closeMailModal} disabled={mailSending} aria-label="메일 발송 창 닫기">
								<X size={18} />
							</button>
						</header>
						<div className="common-popup-body wa-registration-mail-content">
							{storedMailAddresses.map((address, index) => {
								const label = index === 0 ? '이메일 주소' : '리스 이메일 주소';
								return (
									<div className="wa-registration-mail-row" key={index}>
										<label>
											<input id={`registration-mail-recipient-${index}`} type="radio" name="registration-mail-recipient" aria-label={`${label} 선택`}
												value={String(index)} checked={selectedMailOption === String(index)} disabled={mailSending}
												onChange={event => setSelectedMailOption(event.target.value)} />
											<span>{label}</span>
										</label>
										<label className="wa-registration-mail-address" htmlFor={`registration-mail-recipient-${index}`}>{address}</label>
									</div>
								);
							})}
							<div className="wa-registration-mail-row wa-registration-mail-custom">
								<label>
									<input type="radio" name="registration-mail-recipient" aria-label="직접 입력 선택"
										value="CUSTOM" checked={selectedMailOption === 'CUSTOM'} disabled={mailSending}
										onChange={() => { setSelectedMailOption('CUSTOM'); directMailInputRef.current.focus(); }} />
									<span>직접 입력</span>
								</label>
								{/* 수동 수신자는 아이디와 도메인을 합쳐 발송하며 저장된 주소는 변경하지 않는다. */}
								<div className={`wa-registration-mail-inputs${directMailDomainOption === '__DIRECT_EMAIL__' ? ' direct' : ''}`}>
									<input ref={directMailInputRef} type="text" aria-label="직접 입력 이메일 아이디" maxLength={254}
										placeholder="이메일 아이디" value={directMail} disabled={mailSending}
										onChange={event => { setDirectMail(event.target.value); setSelectedMailOption('CUSTOM'); }} />
									{directMailDomainOption === '__DIRECT_EMAIL__' && <div className="wa-registration-email-text">
										<span className="wa-registration-email-at" aria-hidden="true">@</span>
										<input type="text" aria-label="직접 입력 이메일 도메인" maxLength={253}
											placeholder="company.com" value={directMailDomain} disabled={mailSending}
											onChange={event => { setDirectMailDomain(event.target.value); setSelectedMailOption('CUSTOM'); }} />
									</div>}
									<RegistrationEmailDomainSelect id="registration-mail-domain" label="직접 입력 이메일"
										value={directMailDomainOption} disabled={mailSending}
										options={[...emailDomainOptions.map(option => ({ ...option, LABEL: `@${option.CODE_NM}` })),
											{ CODE_ID: '__DIRECT_EMAIL__', LABEL: '@직접입력' }]}
										onChange={event => {
											const code = event.target.value;
											setDirectMailDomainOption(code);
											setDirectMailDomain(code === '__DIRECT_EMAIL__' ? '' : emailDomainOptions.find(option => option.CODE_ID === code)?.CODE_NM || '');
											setSelectedMailOption('CUSTOM');
										}} />
								</div>
							</div>
							{(mailRequested || String(dsNewCar.CARP_SEND_YN || '').toUpperCase() === 'Y') && (
								<p className="wa-registration-mail-notice">이미 보냈던 건입니다. 전송을 누르면 다시 발송합니다.</p>
							)}
							{mailModal.error && <p className="wa-registration-mail-error" role="alert">{mailModal.error}</p>}
						</div>
						<footer className="common-popup-footer">
							<button type="button" className="common-popup-btn wa-registration-mail-close" onClick={closeMailModal} disabled={mailSending} autoFocus>닫기</button>
							<button type="button" className="common-popup-btn ok" onClick={handleRegistrationMail} disabled={mailSending}>
								{mailSending ? '요청 중' : '전송'}
							</button>
						</footer>
					</section>
				</div>,
				document.body
			)}

			{actionHistoryModal.open && createPortal(
				<div
					className="wa-request-modal-backdrop wa-numplate-history-backdrop"
					role="presentation"
					onMouseDown={closeActionHistoryModal}
				>
					<section
						className="wa-action-confirm-frame wa-numplate-history-modal"
						role="dialog"
						aria-modal="true"
						aria-labelledby="wa-numplate-history-title"
						onMouseDown={e => e.stopPropagation()}
					>
						<header className="wa-action-confirm-header">
							<strong id="wa-numplate-history-title">번호 선택 이력</strong>
							<button
								type="button"
								className="wa-request-modal-close"
								onClick={closeActionHistoryModal}
								aria-label="닫기"
							>
								<X size={18} />
							</button>
						</header>
						<div className="wa-numplate-history-tabs" role="tablist">
							<button
								type="button"
								role="tab"
								aria-selected={actionHistoryModal.tab === 'history'}
								className={`wa-numplate-history-tab ${actionHistoryModal.tab === 'history' ? 'active' : ''}`}
								onClick={() => setActionHistoryModal(prev => ({ ...prev, tab: 'history' }))}
							>
								이력
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={actionHistoryModal.tab === 'report'}
								className={`wa-numplate-history-tab ${actionHistoryModal.tab === 'report' ? 'active' : ''}`}
								onClick={() => setActionHistoryModal(prev => ({ ...prev, tab: 'report', imageError: false }))}
							>
								오류제출{errorReportRows.length > 0 ? ` (${errorReportRows.length})` : ''}
							</button>
							<button
								type="button"
								role="tab"
								aria-selected={actionHistoryModal.tab === 'display'}
								className={`wa-numplate-history-tab ${actionHistoryModal.tab === 'display' ? 'active' : ''}`}
								onClick={() => setActionHistoryModal(prev => ({ ...prev, tab: 'display' }))}
							>
								표시내역
							</button>
						</div>
						<div className="wa-numplate-history-content">
							{actionHistoryModal.tab === 'display' ? (
								<NumplateDisplayHistory serviceId={dsService?.SERVICE_ID} />
							) : actionHistoryModal.loading ? (
								<div className="wa-numplate-history-state">이력을 불러오는 중입니다.</div>
							) : actionHistoryModal.error ? (
								<div className="wa-numplate-history-state error">{actionHistoryModal.error}</div>
							) : actionHistoryModal.tab === 'report' ? (
								errorReportRows.length > 0 ? (
									<div className="wa-numplate-report-view">
										<div className="wa-numplate-report-list">
											{errorReportRows.map((row, idx) => {
												const seqNo = row.REPORT_SEQ_NO || String(idx + 1).padStart(2, '0');
												const imageKey = row.ACTION_ID || idx;
												const imageFailed = !!reportImageErrors[imageKey];
												const imageSrc = `/api/newcar/numplate-selection/report-image?serviceId=${encodeURIComponent(dsService?.SERVICE_ID || '')}&seq=${seqNo}&v=${row.ACTION_ID || 0}`;

												return (
													<div key={row.ACTION_ID || idx} className="wa-numplate-report-item">
														<div className="wa-numplate-report-meta">
															<span className="wa-numplate-report-seq">#{seqNo} ({idx + 1}차 제출)</span>
															<span>제출일시: {row.INS_DATE || '-'}</span>
															{row.CAR_NO && row.CAR_NO !== '-' && <span>선택하려던 번호: {row.CAR_NO}</span>}
														</div>
														{dsService?.SERVICE_ID && !imageFailed && (
															<div className="wa-numplate-report-image-box">
																<a href={imageSrc} target="_blank" rel="noopener noreferrer" title="새 창에서 원본 보기">
																	<img
																		src={imageSrc}
																		alt={`고객 오류제출 캡쳐 화면 #${seqNo}`}
																		onError={() => setReportImageErrors(prev => ({ ...prev, [imageKey]: true }))}
																	/>
																</a>
															</div>
														)}
														{imageFailed && <p role="status">캡쳐 이미지를 불러오지 못했습니다.</p>}
														<pre className="wa-numplate-report-detail">{row.DETAIL_TX || '-'}</pre>
													</div>
												);
											})}
										</div>
									</div>
								) : (
									<div className="wa-numplate-history-state">조회된 오류제출 내역이 없습니다.</div>
								)
							) : (
								<div className="wa-numplate-history-table-wrap">
									<table className="wa-numplate-history-table">
										<thead>
											<tr>
												<th>일시</th>
												<th>상태</th>
											</tr>
										</thead>
										<tbody>
											{actionHistoryRows.length > 0 ? (
												actionHistoryRows.map(row => (
													<tr key={row.ACTION_ID}>
														<td>{row.INS_DATE || '-'}</td>
														<td>
															<span className={`wa-numplate-event-badge event-${String(row.EVENT_CD || '').toLowerCase()}`}>
																{NUMPLATE_ACTION_LABELS[row.EVENT_CD] || row.EVENT_CD || '-'}
															</span>
														</td>
													</tr>
												))
											) : (
												<tr>
													<td colSpan={2} className="wa-numplate-history-empty">
														조회된 이력이 없습니다.
													</td>
												</tr>
											)}
										</tbody>
									</table>
								</div>
							)}
						</div>
						<footer className="wa-action-confirm-footer">
							<button
								type="button"
								className="wa-status-action primary"
								onClick={closeActionHistoryModal}
							>
								확인
							</button>
						</footer>
					</section>
				</div>,
				document.body
			)}

			{templateDownloading && (
			    <div
			        style={{
			            position: 'fixed',
			            top: 0,
			            left: 0,
			            width: '100vw',
			            height: '100vh',
			            backgroundColor: 'rgba(0, 0, 0, 0.6)',
			            zIndex: 999999,
			            display: 'flex',
			            alignItems: 'center',
			            justifyContent: 'center'
			        }}
			    >
			        <div
			            style={{
			                color: '#fff',
			                fontSize: '24px',
			                fontWeight: 'bold'
			            }}
			        >
			            로딩 중...
			        </div>
			    </div>
			)}
		</div>
    );
};

export default WaNewcarDetail;

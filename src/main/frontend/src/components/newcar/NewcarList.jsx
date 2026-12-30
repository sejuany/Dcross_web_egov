import React, { useState, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, RotateCcw, Search } from 'lucide-react';
import { useTabs, useTabPageState } from '../../context/TabContext'; // 전역 탭
import axios from 'axios';
import './NewcarList.css';
import { AgGridReact } from 'ag-grid-react';
import { ModuleRegistry, AllCommunityModule } from 'ag-grid-community';
import 'ag-grid-community/styles/ag-theme-alpine.css';
import { useAuth } from '../../context/AuthContext';
import ErpSection from '../common/ErpSection';
import ErpField from '../common/ErpField';
import CommonMultiSelect from '../common/CommonMultiSelect';
import NewcarPDFUpload from './NewcarPDFUpload';
import { exportAgGridToXlsx } from '../../utils/xlsxExport';
import { getNewcarListColumns, wb001StatusOptions } from './newcarListColumns';

// Register AG Grid modules
ModuleRegistry.registerModules([AllCommunityModule]);

const getFormattedDateOffset = (offsetDays) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const getUserCompanyId = (user) => String(
    user?.company_ID ||
    user?.COMPANY_ID ||
    user?.companyId ||
    user?.company_id ||
    ''
).trim().toUpperCase();

const timeOptions = [
    { label: '8시', value: '08' },
    { label: '9시', value: '09' },
    { label: '10시', value: '10' },
    { label: '11시', value: '11' },
    { label: '12시', value: '12' },
    { label: '13시', value: '13' },
    { label: '14시', value: '14' },
    { label: '15시', value: '15' },
    { label: '16시', value: '16' },
    { label: '17시', value: '17' },
];

const getInitialSearchFilters = (user) => ({
    workCode: '010',
    companyID: user.company_ID === 'dacos' ? '' : user.company_ID,
	govtId: '',
    userNM: '',
    customerNM: '',
    carNo: '',
    startDate: getFormattedDateOffset(-14),
    endDate: getFormattedDateOffset(0),
    nullOpt: '',
    processStatus: user.member_GB === 'SU' ? 'C_REQ' : '전체',
    deliveryType: '',
    deliveryStatus: '전체',
    ...(getUserCompanyId(user) === 'WB002' ? { ntaxYn: '', branchId: '' } : {}),
    ...(getUserCompanyId(user) === 'WB001' ? {
        dateType: 'REGIST_DATE',
        startDate: getFormattedDateOffset(0),
        endDate: getFormattedDateOffset(30),
        dateDirection: 'future',
        processStatus: '',
        deliveryStatus: '',
        branchId: '',
        linkId: ''
    } : {}),
	selectedTimes: [],
	selectedDeliveryGb: []
});

const NewcarList = ({ isW = false }) => {
    const location = useLocation();
    const listPath = isW ? '/newcar/newcar-list-w' : '/newcar/newcar-list';
    const requestTitle = isW ? '신규등록(W)' : '신규등록';
	const { activeTabId, addTab, removeTab } = useTabs(); // 탭 관리
    const gridRef = useRef(null);
	const fileInputRef = useRef(null);
    const { user } = useAuth(); // 로그인 사용자 정보 가져오기
    const memberGb = user?.member_GB || '';
    const companyId = getUserCompanyId(user);
    let requestTabId = isW ? 'newcar-request-w' : 'newcar-request';
    if (isW && companyId === 'WB002') {
        requestTabId = 'newcar-request-wb002';
    }
    const requestPath = `/newcar/${requestTabId}`;
    const isWb001Company = companyId === 'WB001';
    const isWb002Company = companyId === 'WB002';
    const [codeMap, setCodeMap] = useState({});
    const [codeListMap, setCodeListMap] = useState({});
    const [companyList, setCompanyList] = useState([]);
    const [branchList, setBranchList] = useState([]);
    const [toastMessage, setToastMessage] = useState('');
    const [rowData, setRowData] = useState([]);
    const [totalCount, setTotalCount] = useState(0);
	const [showReqModal, setShowReqModal] = useState(false);
    const [showPdfUploadModal, setShowPdfUploadModal] = useState(false);
	const [showErrorModal, setShowErrorModal] = useState(false);
	const [errorMessage, setErrorMessage] = useState('');
	const [selectedRows, setSelectedRows] = useState([]);
	const [loading, setLoading] = useState(false);
    const [searchFilters, setSearchFilters] = useTabPageState(
        isWb001Company ? 'wb001SearchFilters' : 'searchFilters', () => getInitialSearchFilters(user)
    );

    const fetchNewCarList = async () => {
        try {
            const cleanParam = (val) => (val === '전체' || val === '전체 (회사)' || val === '전체 (관청)') ? '' : val;

            const params = {
                WORK_CD: searchFilters.workCode,
                COMPANY_ID: cleanParam(searchFilters.companyID),
                GOVT_ID: cleanParam(searchFilters.govtId),
                USER_NM: searchFilters.userNM,
                CUSTOMER_NM: searchFilters.customerNM,
                CAR_NO: searchFilters.carNo,
                START_DT: searchFilters.startDate.replace(/-/g, ''),
                END_DT: searchFilters.endDate.replace(/-/g, ''),
                NULL_OPT: searchFilters.nullOpt,
                PROC_ST: cleanParam(searchFilters.processStatus),
                NUM_PROC_ST: cleanParam(searchFilters.deliveryStatus),
				TIME_DVSN: searchFilters.selectedTimes.join(','),
				DELIVERY_GB: searchFilters.selectedDeliveryGb.join(','),
				
			    BRANCH_ID: user.member_GB === 'BA' || user.member_GB === 'SA' ? user.branch_ID : '',
                SANGSA_ID: user.member_GB === 'SA' ? user.sangsa_ID : '',
                // 삼천리는 감면·전시장으로 조회하며 화면에서 숨긴 배송·시간 조건은 보내지 않는다.
                ...(isWb002Company ? {
                    NTAX_YN: searchFilters.ntaxYn || '', BRANCH_ID: searchFilters.branchId || '',
                    NUM_PROC_ST: '', TIME_DVSN: '', DELIVERY_GB: ''
                } : {}),
                ...(isWb001Company ? {
                    DATE_CD: searchFilters.dateType,
                    BRANCH_ID: searchFilters.branchId,
                    CUSTOMER_NM: searchFilters.customerNM.trim(),
                    LINK_ID: searchFilters.linkId.trim(),
                    STATUS_LABEL: searchFilters.processStatus,
                    PROC_ST: ''
                } : {})
            };

            const response = await axios.post('/api/newcar/list', params);
            if (response.data.success) {
                setRowData(response.data.list);
                setTotalCount(response.data.list.length);
            }
        } catch (error) {
            console.error('신규신청현황 조회 실패:', error);
			if (error.response?.status === 401 || error.response?.status === 403) {
	            setToastMessage('세션이 만료되었습니다. 다시 로그인해주세요.');
				setTimeout(() => {window.location.href = '/login';}, 2000); // 2초 후 이동
				return;
	        }
	        setToastMessage('데이터 조회에 실패했습니다.');
            setTimeout(() => setToastMessage(''), 2500);
        }
    };

    const fetchCodes = async () => {
        try {
            const groupIds = ['SGB', 'PR_ST', 'PAYST', 'FUEL', 'IMPST', 'DELIV', 'CARKD', 'GOVT', 'NUMST', 'DLVGB'];
            const responses = await Promise.all(
                groupIds.map(id => axios.get(`/api/codes/${id}`))
            );

            const newCodeMap = {};
            const newCodeListMap = {};
            responses.forEach((res, index) => {
                const groupId = groupIds[index];
                if (res.data.success) {
                    newCodeListMap[groupId] = res.data.codes;
                    const tempMap = {};
                    res.data.codes.forEach(code => {
                        tempMap[code.CODE_ID] = code.CODE_NM;
                    });
                    newCodeMap[groupId] = tempMap;
                }
            });
            setCodeMap(newCodeMap);
            setCodeListMap(newCodeListMap);
            console.log(newCodeListMap);
        } catch (error) {
            console.error('공통 코드 조회 실패:', error);
        }
    };

    const formatCode = React.useCallback((groupId, value) => {
        return codeMap[groupId] && codeMap[groupId][value] ? codeMap[groupId][value] : value;
    }, [codeMap]);

    useEffect(() => {
        fetchCodes();
        fetchNewCarList();
    }, []);

    useEffect(() => {
        const fetchCompanies = async () => {
            try {
                // 사용자의 요청에 따라 관청(govtId) 조건 없이 WORK_CD='010'에 해당하는
                // 전체 회사 목록을 한 번만 불러와서 리스트에 넣어줍니다.
                const response = await axios.get('/api/companies', {
                    params: {
                        workCd: '010' // 업무구분 신규등록 고정
                    }
                });
                if (response.data.success) {
                    setCompanyList(response.data.list);
                }
                // 전시장 선택지는 기존 지점 조회를 사용한다. 실제 목록 권한은 서버에서 제한한다.
                if (isWb001Company || isWb002Company) {
                    const branches = await axios.get('/api/branch/list', { params: { companyId } });
                    if (branches.data.success) setBranchList(branches.data.list);
                }
            } catch (error) {
                console.error('회사 목록 갱신 실패:', error);
            }
        };
        fetchCompanies();
    }, [companyId, isWb001Company, isWb002Company]);

    const columnDefs = React.useMemo(() => getNewcarListColumns({
        companyId, memberGb, formatCode
    }), [companyId, memberGb, formatCode]);

    const openRequestDetail = (row) => {
        const serviceId = String(row?.SERVICE_ID ?? '').trim();

        if (!serviceId) {
            setToastMessage('접수번호가 없어 상세 화면으로 이동할 수 없습니다.');
            setTimeout(() => setToastMessage(''), 2500);
            return;
        }

        addTab(requestTabId, requestTitle, requestPath, {
            state: {
                receiptNo: serviceId,
                detailOpenKey: `${serviceId}-${Date.now()}`
            }
        });
    };

    const handleRowDoubleClicked = (event) => {
        openRequestDetail(event.data);
    };

    const handleRegistClick = () => {
		addTab(requestTabId, requestTitle, requestPath);
    };

    const handlePdfUploadClick = () => {
        setShowPdfUploadModal(true);
    };

    const handleSearchClick = () => {
		fetchNewCarList();

	    gridRef.current?.api?.deselectAll();
	    setSelectedRows([]);
    };

	const handleExcelClick = () => {
	    fileInputRef.current.click();
	};

	const handleReqClick = () => {
	    const rows = gridRef.current?.api?.getSelectedRows() || [];
	    if (rows.length === 0) {
			setToastMessage('선택된 건이 없습니다.');
		    setTimeout(() => setToastMessage(''), 2500);
		    return;
	    }

	    const invalidRows = rows.filter(row => row.PROC_ST !== 'W_REQ');

	    if (invalidRows.length > 0) {
			setToastMessage('처리상태가 신청대기인 건만 신청 가능합니다.');
		    setTimeout(() => setToastMessage(''), 2500);
		    gridRef.current?.api?.deselectAll();
		    setSelectedRows([]);
	        return;
	    }

	    setSelectedRows(rows);
	    setShowReqModal(true);
	};

	const handleReqConfirm = async () => {
		setLoading(true);
	    try {
			const payload = selectedRows.map(row => ({SERVICE_ID: row.SERVICE_ID}));
			const res = await axios.post('/api/newcar/request-process', payload);

	        // 성공
	        if (res.data.success) {
				setToastMessage('신청이 완료되었습니다.');
				// 선택 상태 초기화
	            setSelectedRows([]);
	            gridRef.current?.api?.deselectAll();
	            await fetchNewCarList();
	        } else {
	            alert(res.data.message || '신청 실패');
	        }

	    } catch (err) {
	        setToastMessage('신청 중 오류가 발생했습니다.');
	    } finally {
			setLoading(false);
	        setShowReqModal(false);
	    }
	};

	const handlePbEndClick = async () => {
		try {
	        const rows = gridRef.current?.api?.getSelectedRows() || [];

	        if (rows.length === 0) {
	            setToastMessage('선택된 건이 없습니다.');
	            setTimeout(() => setToastMessage(''), 2500);
	            return;
	        }

	        // 상태 검증
	        const invalidRows = rows.filter(
	            row => row.PROC_ST !== 'P_REQ' && row.PROC_ST !== 'PREND'
	        );

	        if (invalidRows.length > 0) {
	            setToastMessage('납부요청 또는 등록비용 납부 상태만 처리 가능합니다.');
	            setTimeout(() => setToastMessage(''), 2500);
	            return;
	        }

	        // 상태 변경
	        const payload = rows.map(row => {
	            let nextStatus = '';

	            if (row.PROC_ST === 'P_REQ') {
	                nextStatus = 'PBEND'; // 차량대금 납부
	            } else if (row.PROC_ST === 'PREND') {
					// 오늘 날짜를 yyyymmdd 형식으로 생성
			        const today = new Date();
			        const todayStr =
			            today.getFullYear().toString() +
			            String(today.getMonth() + 1).padStart(2, '0') +
			            String(today.getDate()).padStart(2, '0');
			        // 등록예정일이 오늘 이하이면 심사요청
			        if (row.REGIST_DATE <= todayStr) {
			            nextStatus = 'S_REQ'; // 심사요청
			        } else {
			            nextStatus = 'P_END'; // 납부완료
			        }
	            }

	            return {
	                SERVICE_ID: row.SERVICE_ID,
	                PROC_ST: nextStatus
	            };
	        });

	        const res = await axios.post('/api/newcar/payment-process', payload);

	        if (res.data.success) {
	            setToastMessage('차량대금 납부 처리가 완료되었습니다.');
	            setTimeout(() => setToastMessage(''), 2500);

	            gridRef.current?.api?.deselectAll();
	            setSelectedRows([]);
	            await fetchNewCarList();
	        } else {
	            setToastMessage(res.data.message || '처리 실패!');
	            setTimeout(() => setToastMessage(''), 2500);
	        }

	    } catch (err) {
			if (err.response?.status === 401 || err.response?.status === 403) {
	            setToastMessage('세션이 만료되었습니다. 다시 로그인해주세요.');
				setTimeout(() => {window.location.href = '/login';}, 2000); // 2초 후 이동
				return;
	        }
	        setToastMessage('납부 처리 중 오류가 발생했습니다.');
	        setTimeout(() => setToastMessage(''), 2500);
	    }
	}

	const handleExcelUpload = async () => {
	    try {
	        const fileInput = fileInputRef.current;
	        const file = fileInput?.files?.[0];

	        if (!file) {
	            setToastMessage('파일이 없습니다.');
	            return;
	        }

	        const formData = new FormData();
	        formData.append('file', file);

	        const res = await axios.post('/api/newcar/excel-upload', formData);

			if (res.data?.data?.success) {
			    const insertCount = res.data.data?.insertCount ?? 0;
			    setToastMessage('업로드 완료 ' + insertCount + '건');
			    fetchNewCarList();
			} else {
				// 로그인 만료 처리
				if (res.data?.message === '로그인 정보 없음') {
					setToastMessage('세션이 만료되었습니다. 다시 로그인해주세요.');
					setTimeout(() => {window.location.href = '/login';}, 2000);
					return;
				}

				const msg =	res.data?.message || res.data?.data?.message || (res.data?.data?.errors?.length ? res.data.data.errors.map(e => `${e.row}행: ${e.errors.join(', ')}`).join('\n') : '');
				setErrorMessage(msg || '등록 실패');
				setShowErrorModal(true);
	        }
	    } catch (err) {
			if (err.response?.status === 401 || err.response?.status === 403) {
	            setToastMessage('세션이 만료되었습니다. 다시 로그인해주세요.');
				setTimeout(() => {window.location.href = '/login';}, 2000); // 2초 후 이동
				return;
	        }
	        setToastMessage('등록 중 오류 발생');
	    } finally {
           fileInputRef.current.value = '';
		   setTimeout(() => setToastMessage(''), 2500);
		}
	};

    const handleResetClick = () => {
        setSearchFilters(getInitialSearchFilters(user));
		gridRef.current?.api?.deselectAll();
    };

    const changeWb001Filter = (key, value) => {
        setSearchFilters(previous => ({ ...previous, [key]: value }));
    };

    const setWb001DateRange = (days) => {
        setSearchFilters(previous => {
            // 폴스타처럼 내일은 종료일만 바꾸고, 1주일·1개월에만 과거·미래 방향을 적용한다.
            if (days === 1) return { ...previous, endDate: getFormattedDateOffset(1) };
            const isPast = previous.dateDirection === 'past';
            return {
                ...previous,
                startDate: getFormattedDateOffset(isPast ? -days : 0),
                endDate: getFormattedDateOffset(isPast ? 0 : days)
            };
        });
    };

    const handleExportExcel = () => {
        const exported = exportAgGridToXlsx(
            gridRef.current?.api,
            `신규신청현황_${new Date().toISOString().split('T')[0]}.xlsx`,
            '신규신청현황'
        );

        if (!exported) {
            setToastMessage('내보낼 데이터가 없습니다.');
            setTimeout(() => setToastMessage(''), 2500);
        }
    };

    const handleCellClicked = (event) => {
        const copyAllowedFields = ['SERVICE_ID', 'CARID_NO', 'CAR_NO'];

        // 클릭한 셀의 컬럼 필드명이 배열에 포함되어 있고 값이 존재할 때
        if (copyAllowedFields.includes(event.colDef.field) && event.value) {
            navigator.clipboard.writeText(event.value)
                .then(() => {
                    // 알림창 대신 커스텀 토스트 메시지로 출력
                    setToastMessage(`"${event.value}" 복사되었습니다.`);
                    setTimeout(() => setToastMessage(''), 2500);
                })
                .catch(err => {
                    console.error('클립보드 복사 실패:', err);
                });
        }
    };

    const handleCloseClick = () => {
		if (!activeTabId) return;
	    removeTab(activeTabId);
    };

    const defaultColDef = React.useMemo(() => ({ 
			sortable: true, 
			resizable: true, 	
	        sortingOrder: ['asc', 'desc', null],
	        unSortIcon: true, }), []);

    const handleGridRowDataUpdated = React.useCallback(() => {
        gridRef.current?.api?.deselectAll();
    }, []);

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (location.pathname !== listPath) return;

            switch (e.key) {
                case 'F2':
                    e.preventDefault();
                    handleSearchClick();
                    break;
                case 'F3':
                    e.preventDefault();
                    handleReqClick();
                    break;
                case 'F7':
                    e.preventDefault();
                    handleExportExcel();
                    break;
                case 'F8':
                    e.preventDefault();
                    handleResetClick();
                    break;
                case 'F9':
                    e.preventDefault();
                    handleCloseClick();
                    break;
				case 'F10':
                    e.preventDefault();
                    handleRegistClick();
                    break;
                default:
                    break;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [location.pathname, searchFilters, listPath, requestTabId, requestTitle, requestPath]);
	
	const memberGbConfig = {
	    SA: {
	        processStatuses: ['C_REQ', 'SAV', 'W_REQ', 'P_REQ', 'PBEND', 'PREND', 'P_END', 'S_REQ', 'S_END', 'J_REQ', 'END'],
	        deliveryGbs: ['ILSAN', 'HANAM', 'BUSAN', 'DAEGU', 'DAEJE', 'GWANG', 'SEOUL', 'SUWON', 'JEJU', 'INPUT']
	    },
	    CA: {
	        processStatuses: ['C_REQ', 'SAV', 'W_REQ', 'P_REQ', 'PBEND', 'PREND', 'P_END', 'S_REQ', 'S_END', 'J_REQ', 'END'],
	        deliveryGbs: ['ILSAN', 'HANAM', 'BUSAN', 'DAEGU', 'DAEJE', 'GWANG', 'SEOUL', 'SUWON', 'JEJU', 'INPUT']
	    },
	    SU: {
	        processStatuses: ['C_REQ', 'SAV', 'W_REQ', 'P_REQ', 'PBEND', 'PREND', 'P_END', 'S_REQ', 'S_END', 'J_REQ', 'END'],
	        deliveryGbs: ['ILSAN', 'HANAM', 'BUSAN', 'DAEGU', 'DAEJE', 'GWANG', 'SEOUL', 'SUWON', 'JEJU', 'INPUT']
	    }
	};
	
	const config = memberGbConfig[memberGb] || {};
	
	// 관청은 공통 코드 전체를 제공하고, 실제 조회 권한은 서버에서 적용한다.
	const govtOptions = codeListMap['GOVT'] || [];
	
	const processStatusOptions = React.useMemo(() => {
	    const allStatuses = codeListMap['PR_ST'] || [];

	    if (!config.processStatuses) {
	        return allStatuses;
	    }

	    return allStatuses.filter(code =>
	        config.processStatuses.includes(code.CODE_ID)
	    );
	}, [codeListMap, config.processStatuses]);
	
	const dlvOptions = React.useMemo(() => {
	    const allOptions = (codeListMap['DLVGB'] || []).map(code => ({
	        label: code.CODE_NM,
	        value: code.CODE_ID
	    }));

	    if (!config.deliveryGbs) {
	        return allOptions;
	    }

	    return allOptions.filter(option =>
	        config.deliveryGbs.includes(option.value)
	    );
	}, [codeListMap, config.deliveryGbs]);

    return (
        <div className="status-container">
            {/* 토스트 메시지 영역 */}
            {toastMessage && (
                <div className="toast-notification">
					{toastMessage.split('\n').map((line, idx) => (
				        <React.Fragment key={idx}>
				            {line}
				            <br />
				        </React.Fragment>
				    ))}
                </div>
            )}

            {/* 상단 툴바 부분(버튼) */}
            {!isWb001Company && <div className="status-toolbar">
                <div className="toolbar-left">
                    {/*<button className="btn-status" onClick={handleRegistClick}>등록[F10]</button>*/}
					{/* SA만 보이게 */}
					{(memberGb === 'SA' || memberGb === 'CA') && (
						<>
							<button className="btn-status blue" onClick={handleReqClick} style={{ marginLeft: '10px' }}>신청[F3]</button>
						</>
					)}
                    <span className="title-count">{totalCount}</span> 건
                    {/* 삼천리 업로드는 한 메뉴에서 선택한다. */}
                    {(memberGb === 'SA' || memberGb === 'CA') && isWb002Company && <>
                        <details className="wb002-upload-menu">
                            <summary className="btn-status">업로드 ▾</summary>
                            <div className="wb002-upload-items">
                                <button type="button" onClick={event => { event.currentTarget.closest('details').open = false; handleExcelClick(); }}>등록요청 <span>엑셀</span></button>
                                <button type="button" onClick={event => { event.currentTarget.closest('details').open = false; handlePdfUploadClick(); }}>제작증 <span>PDF</span></button>
                                {/* 서류 링크 발송은 4~5페이지 작업에서 연결한다. */}
                                <button type="button" disabled title="서류 링크 발송 준비 중입니다.">서류 <span>링크 발송</span></button>
                            </div>
                        </details>
                        <input type="file" ref={fileInputRef} hidden accept=".xlsx,.xls" onChange={handleExcelUpload} />
                    </>}
                    {(memberGb === 'SA' || memberGb === 'CA') && !isWb002Company && (
                        <>
                            <button className="btn-status red" onClick={handleExcelClick} style={{ marginLeft: '10px' }}>Excel 업로드</button>
                            <input
                                type="file"
                                ref={fileInputRef}
                                style={{ display: 'none' }}
                                accept=".xlsx,.xls"
                                onChange={handleExcelUpload}
                            />
                            <button className="btn-status yellow" onClick={handlePbEndClick} style={{ marginLeft: '10px' }}>차량대금 납부</button>
                        </>
                    )}
                </div>
                <div className="toolbar-right">
                    {/*<button className="btn-status">통합영수증</button>
                    <button className="btn-status red">세금계산서</button>
                    <button className="btn-status grey">입금처리</button>*/}
                    <button className="btn-status" onClick={handleSearchClick}>조회[F2]</button>
                    <button className="btn-status" onClick={handleExportExcel}>엑셀[F7]</button>
                    <button className="btn-status" onClick={handleResetClick}>초기화[F8]</button>
                    <button className="btn-status" onClick={handleCloseClick}>닫기[F9]</button>
                </div>
            </div>}

            {showPdfUploadModal && (
                <div className="pdf-upload-modal-overlay">
                    <div className="pdf-upload-modal-box">
                        <NewcarPDFUpload
                            compact
                            onClose={() => setShowPdfUploadModal(false)}
                            onCompleted={() => fetchNewCarList()}
                        />
                    </div>
                </div>
            )}

            {/* 검색 조건 부분 */}
            {isWb001Company ? (
                <section className="wb001-search" aria-label="신규신청현황 검색 조건">
                    {/* 설계서 7페이지처럼 기간, 검색 항목, 조회 버튼을 왼쪽부터 배치한다. */}
                    <div className="wb001-period">
                        <div className="wb001-date-inputs">
                            <select aria-label="조회 기준일자" value={searchFilters.dateType}
                                onChange={event => changeWb001Filter('dateType', event.target.value)}>
                                <option value="REGIST_DATE">등록예정일</option>
                                <option value="REQUEST_DATE">신청일자</option>
                                <option value="JUDGE_DATE">등록일</option>
                            </select>
                            <input type="date" aria-label="조회 시작일" value={searchFilters.startDate}
                                onChange={event => changeWb001Filter('startDate', event.target.value)} />
                            <span>~</span>
                            <input type="date" aria-label="조회 종료일" value={searchFilters.endDate}
                                onChange={event => changeWb001Filter('endDate', event.target.value)} />
                        </div>
                        <div className="wb001-date-buttons">
                            {[[0, '오늘'], [1, '내일'], [7, '1주일'], [30, '1개월']].map(([days, label]) => (
                                <button key={days} type="button" onClick={() => setWb001DateRange(days)}>{label}</button>
                            ))}
                            <div className="wb001-date-direction" role="group" aria-label="조회 기간 방향">
                                {[['past', '과거'], ['future', '미래']].map(([direction, label]) => (
                                    <button key={direction} type="button"
                                        aria-pressed={searchFilters.dateDirection === direction}
                                        onClick={() => changeWb001Filter('dateDirection', direction)}>{label}</button>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className="wb001-filters">
                        <label>전시장
                            <select value={searchFilters.branchId} onChange={event => changeWb001Filter('branchId', event.target.value)}>
                                <option value="">전체</option>
                                {branchList.map(branch => <option key={branch.BRANCH_ID} value={branch.BRANCH_ID}>{branch.BRANCH_NM}</option>)}
                            </select>
                        </label>
                        <label>처리상태
                            <select value={searchFilters.processStatus} onChange={event => changeWb001Filter('processStatus', event.target.value)}>
                                <option value="">전체</option>
                                {wb001StatusOptions.map(status => <option key={status}>{status}</option>)}
                            </select>
                        </label>
                        <label>번호판 배송상태
                            <select value={searchFilters.deliveryStatus} onChange={event => changeWb001Filter('deliveryStatus', event.target.value)}>
                                <option value="">전체</option>
                                <option value="BEFORE">미배송</option>
                                <option value="DELIVERY">배송</option>
                            </select>
                        </label>
                        {[['customerNM', '소유자명', '소유자명 입력'], ['carNo', '차량/차대번호', '번호 입력'], ['linkId', '커미션 번호', '커미션 번호 입력']]
                            .map(([key, label, placeholder]) => (
                                <label key={key}>{label}
                                    <input type="text" value={searchFilters[key]} placeholder={placeholder}
                                        onChange={event => changeWb001Filter(key, event.target.value)} />
                                </label>
                            ))}
                    </div>
                    <div className="wb001-search-actions">
                        <button type="button" className="wb001-search-submit" onClick={handleSearchClick}>
                            <Search size={15} aria-hidden="true" />조회[F2]
                        </button>
                        <button type="button" title="엑셀[F7]" onClick={handleExportExcel}><Download size={14} aria-hidden="true" />엑셀</button>
                        <button type="button" title="초기화[F8]" onClick={handleResetClick}><RotateCcw size={14} aria-hidden="true" />초기화</button>
                    </div>
                </section>
            ) : <ErpSection isHeader={true}>
                <div className="erp-row">
                    <ErpField label="신청구분" span={5}>
                        {/* 업무구분은 '010' (신규등록)으로 고정 */}
                        <select className="erp-input" value={searchFilters.workCode} disabled>
                            <option value="010">신규등록</option>
                        </select>
                        <select className="erp-input" value={searchFilters.companyID} onChange={e => setSearchFilters({ ...searchFilters, companyID: e.target.value })} disabled={user.company_ID !== 'dacos'}>
                            <option value="">전체</option>
                            {companyList.map(comp => (
                                <option key={comp.COMPANY_ID} value={comp.COMPANY_ID}>{comp.COMPANY_NM}</option>
                            ))}
                        </select>
						<select className="erp-input" value={searchFilters.govtId} onChange={e => setSearchFilters({ ...searchFilters, govtId: e.target.value })}>
						    <option value="">전체</option>
						    {govtOptions.map(code => (
						        <option key={code.CODE_ID} value={code.CODE_ID}>
						            {code.CODE_NM}
						        </option>
						    ))}
						</select>
                    </ErpField>
                    <ErpField label={isWb002Company ? 'SC명' : '신청자명'} span={2}>
                        <input type="text" aria-label={isWb002Company ? 'SC명' : '신청자명'} className="erp-input erp-input-text" value={searchFilters.userNM} onChange={e => setSearchFilters({ ...searchFilters, userNM: e.target.value })} />
                    </ErpField>
                    <ErpField label="고객명" span={2}>
                        <input type="text" className="erp-input erp-input-text" value={searchFilters.customerNM} onChange={e => setSearchFilters({ ...searchFilters, customerNM: e.target.value })} />
                    </ErpField>
                    <ErpField label="차량/차대번호" span={3} fontSize="11px">
                        <input type="text" className="erp-input erp-input-text" value={searchFilters.carNo} onChange={e => setSearchFilters({ ...searchFilters, carNo: e.target.value })} />
                    </ErpField>
                </div>
                <div className="erp-row">
                    <ErpField label="신청일자" span={5}>
                        <input type="date" className="erp-input erp-input-text" value={searchFilters.startDate} onChange={e => setSearchFilters({ ...searchFilters, startDate: e.target.value })} style={{ width: '40%', display: 'flex'}}/>
                        <span>~</span>
                        <input type="date" className="erp-input erp-input-text" value={searchFilters.endDate} onChange={e => setSearchFilters({ ...searchFilters, endDate: e.target.value })}  style={{ width: '40%', display: 'flex'}}/>
                        {!isWb002Company && <CommonMultiSelect
						    options={timeOptions}
						    selectedValues={searchFilters.selectedTimes || []}
						    setSelectedValues={(newTimes) => {
						        // newTimes가 배열인지 확인하고 상태 업데이트
						        setSearchFilters(prev => ({
						            ...prev,
						            selectedTimes: typeof newTimes === 'function' ? newTimes(prev.selectedTimes) : newTimes
						        }));
						    }}
                        />}
                    </ErpField>
                    <ErpField label="처리상태" span={2}>
						<select className="erp-input" value={searchFilters.processStatus} onChange={e => setSearchFilters({ ...searchFilters, processStatus: e.target.value })}>
						    <option value="전체">전체</option>
						    {processStatusOptions.map(code => (
						        <option key={code.CODE_ID} value={code.CODE_ID}>
						            {code.CODE_NM}
						        </option>
						    ))}
						</select>
                    </ErpField>
                    {/* 삼천리는 기존 배송 조회 자리에서 감면 대상과 전시장을 선택한다. */}
                    {isWb002Company ? <>
                        <ErpField label="감면 대상" span={2}>
                            <select className="erp-input" aria-label="감면 대상" value={searchFilters.ntaxYn || ''} onChange={e => setSearchFilters({ ...searchFilters, ntaxYn: e.target.value })}>
                                <option value="">전체</option><option value="Y">Y</option><option value="N">N</option>
                            </select>
                        </ErpField>
                        <ErpField label="전시장" span={3}>
                            <select className="erp-input" aria-label="전시장" value={searchFilters.branchId || ''} onChange={e => setSearchFilters({ ...searchFilters, branchId: e.target.value })}>
                                <option value="">전체</option>
                                {branchList.map(branch => <option key={branch.BRANCH_ID} value={branch.BRANCH_ID}>{branch.BRANCH_NM}</option>)}
                            </select>
                        </ErpField>
                    </> : <>
                    <ErpField label="배송구분" span={2}>
						<CommonMultiSelect
						    options={dlvOptions}
						    selectedValues={searchFilters.selectedDeliveryGb || []}
						    setSelectedValues={(newDeliGbs) => {
						        // newDeliGbs가 배열인지 확인하고 상태 업데이트
						        setSearchFilters(prev => ({
						            ...prev,
						            selectedDeliveryGb: typeof newDeliGbs === 'function' ? newDeliGbs(prev.selectedDeliveryGb) : newDeliGbs
						        }));
						    }}
						/>
                    </ErpField>
                    <ErpField label="배송상태" span={3}>
						<select className="erp-input" value={searchFilters.deliveryStatus} onChange={e => setSearchFilters({ ...searchFilters, deliveryStatus: e.target.value })}>
                            <option value="전체">전체</option>
                            {codeListMap['NUMST'] && codeListMap['NUMST'].map(code => (
                                <option key={code.CODE_ID} value={code.CODE_ID}>{code.CODE_NM}</option>
                            ))}
                        </select>
                    </ErpField>
                    </>}
                </div>
            </ErpSection>}

            {/* 데이터 그리드 영역 */}
            <div className="grid-container ag-theme-alpine" style={{ height: '100%', width: '100%', display: 'flex', flexDirection: 'column' }}>
                <div style={{ flex: 1, width: '100%' }}>
                    {/* AG-Grid 컴포넌트: 기본 높이 및 속성들은 NewcarList.css에서 변경할 수 있습니다. */}
                    <AgGridReact
                        ref={gridRef}
                        rowData={rowData}
                        columnDefs={columnDefs}
                        // 기본적으로 모든 컬럼에 적용될 공통 속성: 정렬 가능, 열 너비 조절 가능
                        defaultColDef={defaultColDef}
                        rowSelection="multiple"
                        onRowDoubleClicked={handleRowDoubleClicked}
                        onCellDoubleClicked={handleRowDoubleClicked}
                        onCellClicked={handleCellClicked}
                        rowClassRules={isWb001Company ? { 'wb001-row-complete': ({ data }) => data?.PROC_ST === 'END' } : undefined}
                        onSortChanged={isWb001Company ? ({ api }) => api.refreshCells({ columns: ['wb001RowNumber'], force: true }) : undefined}
						suppressRowClickSelection={false}
					    onRowDataUpdated={handleGridRowDataUpdated}
                    />
                </div>
            </div>
			{showReqModal && (
			    <div className="modal-overlay">
			        <div className="modal-box">
			            <div className="modal-title">
			                신규등록 신청
			            </div>

			            <div className="modal-content">
			                {selectedRows.length} 건 차량을 신규등록 신청하시겠습니까?
			            </div>

			            <div className="modal-footer">
			                <button
			                    className="btn-status grey"
			                    onClick={() => setShowReqModal(false)}
			                >
			                    취소
			                </button>

			                <button
			                    className="btn-status blue"
			                    onClick={handleReqConfirm}
			                >
			                    신청
			                </button>
			            </div>
			        </div>
			    </div>
			)}
			
			{showErrorModal && (
				<div className="modal-overlay">
					<div
						className="modal-box"
						style={{
							width: '400px',
							maxHeight: '500px'
						}}
					>
						<div className="modal-title">
						</div>

						<div
							className="modal-content"
							style={{
								whiteSpace: 'pre-wrap',
								maxHeight: '350px',
								overflowY: 'auto',
								textAlign: 'center'
							}}
						>
							{errorMessage}
						</div>

						<div className="modal-footer">
							<button
								className="btn-status blue"
								onClick={() => setShowErrorModal(false)}
							>
								확인
							</button>
						</div>
					</div>
				</div>
			)}
			
			{loading && (
			    <div className="loading-overlay">
			        <div className="loading-box">
			            <div className="spinner"></div>
			            <div className="loading-text">
			                신청 처리중입니다...
			            </div>
			        </div>
			    </div>
			)}
        </div>
    );
};

export default NewcarList;




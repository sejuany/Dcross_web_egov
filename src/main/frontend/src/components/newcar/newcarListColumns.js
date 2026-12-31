// 신규신청현황 컬럼만 관리한다. 검색·조회·상세 이동은 NewcarList.jsx에서 공통으로 처리한다.
// 기업 추가 시 해당 기업의 컬럼과 마지막 선택 분기를 추가하고 기존 기본 구성을 유지한다.
const formatYyyyMmDd = (value) => {
    const digits = String(value || '').replace(/[^0-9]/g, '');

    if (digits.length !== 8) {
        return value || '';
    }

    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
};

const formatAmount = (value) => {
    const digits = String(value ?? '').replace(/[^0-9-]/g, '');

    if (!digits || digits === '-') {
        return '';
    }

    const numberValue = Number(digits);

    if (Number.isNaN(numberValue)) {
        return value || '';
    }

    return numberValue.toLocaleString('ko-KR');
};
export const wb001StatusOptions = [
    '저장', '등록비입금 요청', '제작증 미업로드', '번호판 선택 요청', '등록준비 완료', '등록 중', '등록 완료',
    '채권 처리중(등록완료)', '지방세 처리중(등록완료)', '처리 완료'
];

export const getNewcarListColumns = ({ companyId, memberGb, formatCode }) => {
    // 기본 사용자 항목 (24개)
    const defaultColumnDefs = [
        { headerCheckboxSelection: true, checkboxSelection: true, width: 40 },
        { headerName: '순번', valueGetter: 'node.rowIndex + 1', width: 40, textAlign: 'center' },
        { headerName: '접수번호', field: 'SERVICE_ID', width: 145 },
        { headerName: '차대번호', field: 'CARID_NO', width: 160 },
        { headerName: '차량번호', field: 'REQ_CAR_NO', width: 110 },
        { headerName: '업무구분', field: 'WORK_CD', width: 90, valueFormatter: params => formatCode('SGB', params.value) },
        { headerName: '신청상태', field: 'PROC_ST', width: 90, valueFormatter: params => formatCode('PR_ST', params.value) },
        { headerName: '납부상태', field: 'PAY_ST', width: 90, valueFormatter: params => formatCode('PAYST', params.value) },
        { headerName: '사용연료', field: 'FUEL_CD', width: 90, valueFormatter: params => formatCode('FUEL', params.value) },
        { headerName: '임판여부', field: 'IMSINUM_YN', width: 90, valueFormatter: params => formatCode('IMPST', params.value) },
        { headerName: '비고', field: 'GOVT_TX', width: 120 },
        { headerName: '배송지', field: 'DELIVERY_ADDR', width: 250 },
        { headerName: '고객명', field: 'CUSTOMER_NM', width: 90 },
        { headerName: '전자납부번호', field: 'TAX_VBANK_NO', width: 120 },
        { headerName: '신청일자', field: 'REQUEST_DT', width: 120 },
        { headerName: '심사일자', field: 'JUDGE_DT', width: 100 },
        { headerName: '배송상태', field: 'NUM_PROC_ST', width: 120, valueFormatter: params => formatCode('NUMST', params.value) },
        { headerName: '배송구분', field: 'DELIVERY_GB', width: 90, valueFormatter: params => {
		    const value = params.value;
	        if (value === 'null' || value == null) {
	            return '';
	        }
	        return formatCode('DLVGB', value);
	    }},
        { headerName: '차량명', field: 'CAR_NM', width: 150 },
        { headerName: '차종', field: 'CAR_KD', width: 90, valueFormatter: params => formatCode('CARKD', params.value) },
        { headerName: '취득가액', field: 'BUY_AMT', width: 100, valueFormatter: params => formatAmount(params.value), cellClass: 'ag-right-cell' },
        { headerName: '소유자명', field: 'OWNER_NM', width: 90 },
        { headerName: '회사명', field: 'COMPANY_NM', width: 120 },
        { headerName: '신청인', field: 'MEMBER_NM', width: 90 },
        { headerName: '관청', field: 'GOVT_ID', width: 90, valueFormatter: params => formatCode('GOVT', params.value) },
    ];

    // SA 사용자 전용 항목 (21개)
	const saColumnDefs = [
        { headerCheckboxSelection: true, checkboxSelection: true, width: 20 },
        { headerName: '순번', valueGetter: 'node.rowIndex + 1', width: 40, textAlign: 'center' },
        { headerName: '처리상태', field: 'PROC_ST', width: 90, valueFormatter: params => formatCode('PR_ST', params.value) },
        { headerName: '등록 예정일자', field: 'REGIST_DATE', width: 120, valueFormatter: params => formatYyyyMmDd(params.value) },
        { headerName: '주문번호', field: 'LINK_ID', width: 145 },
        { headerName: '차대번호', field: 'CARID_NO', width: 160 },
        { headerName: '차량번호', field: 'REQ_CAR_NO', width: 110 },
        { headerName: '소유자명', field: 'OWNER_NM', width: 90 },
		{ headerName: '공급가액', field: 'BUY_AMT', width: 100, valueFormatter: params => formatAmount(params.value), cellClass: 'ag-right-cell' },
        { headerName: '납부상태', field: 'ALL_PAY_YN', width: 90, valueFormatter: params => formatCode('PAYST', params.value) },
        { headerName: '차량대금 납부일자', field: 'BPAY_DT', width: 120 },
        { headerName: '등록비용 납부일자', field: 'PAY_DT', width: 120 },
        { headerName: '입력일자', field: 'REQUEST_DT', width: 120 },
        { headerName: '등록일자', field: 'JUDGE_DT', width: 100 },
		{ headerName: 'Space',  field: 'DELIVERY_GB', width: 90, valueFormatter: params => {
		    const value = params.value;
	        if (value === 'null' || value == null) {
	            return '';
	        }
	        return formatCode('DLVGB', value);
	    }},
        { headerName: '신청SP명', field: 'MEMBER_NM', width: 90 },
        { headerName: '접수번호', field: 'SERVICE_ID', width: 90 },
    ];

	// SU 사용자 전용 항목 (21개)
	const suColumnDefs = [
        { headerCheckboxSelection: true, checkboxSelection: true, width: 20 },
        { headerName: '순번', valueGetter: 'node.rowIndex + 1', width: 40, textAlign: 'center' },
		{ headerName: '처리상태', field: 'PROC_ST', width: 90, valueFormatter: params => formatCode('PR_ST', params.value) },
		{ headerName: '주문번호', field: 'LINK_ID', width: 170 },
        { headerName: '차대번호', field: 'CARID_NO', width: 180 },
		{ headerName: '계약자명', field: 'CUSTOMER_NM', width: 130 },
        { headerName: '입력일자', field: 'REQUEST_DT', width: 120 },
		{ headerName: '등록 예정일자', field: 'REGIST_DATE', width: 130, valueFormatter: params => formatYyyyMmDd(params.value) },
		{ headerName: '공급가액', field: 'BUY_AMT', width: 120, valueFormatter: params => formatAmount(params.value), cellClass: 'ag-right-cell' },
		{ headerName: 'Space',  field: 'DELIVERY_GB', width: 180, valueFormatter: params => {
		    const value = params.value;
	        if (value === 'null' || value == null) {
	            return '';
	        }
	        return formatCode('DLVGB', value);
	    }},
        { headerName: '접수번호', field: 'SERVICE_ID',  flex: 1},
    ];

    // 한성 v2.1 7페이지 순서. 체크박스는 기존 일괄 신청에 사용한다.
    const wb001Columns = [
        { headerCheckboxSelection: true, checkboxSelection: true, width: 40 },
        { headerName: '순번', colId: 'wb001RowNumber', valueGetter: 'node.rowIndex + 1', sortable: false, width: 60 },
        { headerName: '등록예정일', field: 'REGIST_DATE', width: 120, valueFormatter: params => formatYyyyMmDd(params.value) },
        { headerName: '처리상태', field: 'STATUS_LABEL', width: 155 },
        { headerName: '전시장', field: 'BRANCH_NM', width: 100 },
        { headerName: '담당자', field: 'MEMBER_NM', width: 90 },
        { headerName: '커미션 번호', field: 'LINK_ID', width: 145 },
        { headerName: '차량번호', field: 'R_CAR_NO', width: 110, cellClassRules: {
            'wb001-plate-electric': ({ data, value }) => Boolean(value) && data?.NUMPLATE_GB === '7',
            'wb001-plate-corporate': ({ data, value }) => Boolean(value) && ['FG', '2G'].includes(data?.NUMPLATE_GB)
        } },
        { headerName: '차대번호', field: 'CARID_NO', width: 180 },
        { headerName: '소유자 구분', field: 'OWNER_TYPE', width: 105 },
        { headerName: '대표소유자명', field: 'OWNER_NM', width: 135 },
        { headerName: '리스사', field: 'LEASE_COMPANY_NM', width: 130 },
        // 필수서류가 모두 제출된 건을 Y로 표시한다.
        { headerName: '첨부서류', colId: 'ATTACH_STATUS', width: 90, valueGetter: ({ data }) =>
            data?.ATTACH_COMPLETE_YN === 'Y' ? 'Y' : 'N' },
        { headerName: '감면여부', field: 'NTAX_YN', width: 90 },
        // CARD_PAY_YN(납부 확인)이 아닌 취득세 카드납부 선택 여부다.
        { headerName: '카드납부', field: 'CARD_YN', width: 90, valueGetter: ({ data }) => data?.CARD_YN === 'Y' ? 'Y' : 'N' },
        { headerName: '공동명의', field: 'JOINT_OWNER_YN', width: 90 },
        { headerName: '저공해종류', field: 'LOW_POLLUTION_KD', width: 110 },
        { headerName: '저공해 번호', field: 'LOW_POLLUTION_NO', width: 170 },
        { headerName: '입력일', field: 'INS_DATE', width: 120 },
        { headerName: '입금일', field: 'PAY_DT', width: 120 },
        // 번호판을 실제 발송 처리한 날짜를 표시한다.
        { headerName: '배송일', field: 'SEND_YN_DT', width: 120 },
        { headerName: '등록일', field: 'JUDGE_DT', width: 120 },
        { headerName: '비고', field: 'RETURN_TX', width: 150 }
    ];

    // 삼천리 v1.2 3페이지 순서. 서류 판정은 WA001과 같은 공통 목록 응답을 사용한다.
    const wb002Columns = [
        { headerCheckboxSelection: true, checkboxSelection: true, width: 40 },
        { headerName: '순번', valueGetter: 'node.rowIndex + 1', width: 60 },
        { headerName: '등록예정일자', field: 'REGIST_DATE', width: 120, valueFormatter: params => formatYyyyMmDd(params.value) },
        { headerName: '주문(계약서) 번호', field: 'LINK_ID', width: 170 },
        { headerName: '처리상태', field: 'PROC_ST', width: 120, valueFormatter: params => formatCode('PR_ST', params.value) },
        { headerName: '구입 조건', colId: 'BUY_CONDITION', width: 130, valueGetter: ({ data }) => {
            if (data?.TASK_CD === 'NORML' && data.PROC_CD === 'I') return '현금/할부';
            if (data?.TASK_CD === 'LEASE') return data.PROC_CD === 'C' ? '이용자명의리스'
                : data.PROC_CD === 'I' ? '리스' : '';
            return '';
        } },
        { headerName: '차대번호', field: 'CARID_NO', width: 180 },
        { headerName: '차량번호', field: 'R_CAR_NO', width: 110 },
        { headerName: '소유자명', field: 'OWNER_NM', width: 120 },
        { headerName: '(리스)계약자명', field: 'LEASE_CUSTOMER_NM', width: 140 },
        { headerName: '공급가액', field: 'BUY_AMT', width: 130, valueFormatter: params => formatAmount(params.value), cellClass: 'ag-right-cell' },
        { headerName: '감면 대상', field: 'NTAX_YN', width: 90 },
        { headerName: '서류제출', colId: 'ATTACH_STATUS', width: 130, valueGetter: ({ data }) =>
            data?.ATTACH_YN === 'Y' ? (data.ATTACH_COMPLETE_YN === 'Y' ? 'Y(제출완료)' : 'N(미제출)') : '' },
        { headerName: '카드납부', field: 'CARD_YN', width: 90 },
        { headerName: '근저당 설정', colId: 'WB002_MORTGAGE', width: 110, valueGetter: () => '' },
        { headerName: '등록일자', field: 'JUDGE_DT', width: 120 },
        { headerName: '저공해 종류', field: 'LOW_POLLUTION_KD', width: 110 },
        { headerName: '저공해 번호', field: 'LOW_POLLUTION_NO', width: 170 },
        { headerName: '배송일자', field: 'INSTALL_DT', width: 120 },
        { headerName: '전시장', field: 'BRANCH_NM', width: 120 },
        { headerName: '신청SC명', field: 'MEMBER_NM', width: 110 },
        { headerName: '비고', colId: 'WB002_REMARK', width: 150, valueGetter: () => '' },
        { headerName: '입력일자', field: 'INS_DATE', width: 120 }
    ];

    // 기업 전용 구성을 우선하고, 그 외에는 기존 권한별 기본 그리드를 그대로 사용한다.
    if (companyId === 'WB001') return wb001Columns;
    if (companyId === 'WB002') return wb002Columns;
    if (memberGb === 'SA' || memberGb === 'CA') return saColumnDefs;
    if (memberGb === 'SU') return suColumnDefs;
    return defaultColumnDefs;
};

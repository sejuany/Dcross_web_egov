import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { AgGridReact } from 'ag-grid-react';
import { AllCommunityModule, ModuleRegistry } from 'ag-grid-community';
import 'ag-grid-community/styles/ag-theme-alpine.css';
import '../mortgageerase/MortErsList.css';
import { useAuth } from '../../context/AuthContext';
import { useTabs, useTabPageState } from '../../context/TabContext';
import ErpSection from '../common/ErpSection';
import ErpField from '../common/ErpField';
import { exportAgGridToXlsx } from '../../utils/xlsxExport';

ModuleRegistry.registerModules([AllCommunityModule]);

const ROUTE = '/constructequip/ce-mort-ers-list';
const DETAIL_ROUTE = '/constructequip/ce-mort-ers-request';
const OPERATOR_IDS = ['dacos', 'call01', 'call09', 'call17', 'call08', 'call30', 'call22', 'call26', 'call34', 'call40'];

const getUserValue = (user, ...keys) => {
  for (const key of keys) {
    if (user?.[key] !== undefined && user?.[key] !== null) return String(user[key]);
  }
  return '';
};

const dateOffset = (days) => {
  const value = new Date();
  value.setDate(value.getDate() + days);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
};

const initialFilters = (user) => {
  const memberGb = getUserValue(user, 'member_GB', 'MEMBER_GB').toUpperCase();
  const companyId = getUserValue(user, 'company_ID', 'COMPANY_ID');
  const isStaff = memberGb.startsWith('U');
  const isGovt = memberGb === 'GU';
  return {
    companyId: (isStaff || isGovt) ? '' : companyId,
    govtId: isGovt ? companyId : '',
    payerName: '', carNo: '',
    startDate: dateOffset(isGovt ? -14 : -7), endDate: dateOffset(0),
    processStatus: isGovt ? 'S_REQ' : '', payStatus: '', impoYn: '',
    readYn: isGovt ? 'Y' : ''
  };
};

const formatDate = (value) => {
  const text = String(value || '').replace(/[^0-9]/g, '');
  return text.length === 8 ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}` : (value || '');
};

const maskName = (value) => {
  const text = String(value || '').trim();
  if (text.length < 2) return text;
  if (text.length === 2) return `${text[0]}*`;
  return `${text[0]}${'*'.repeat(text.length - 2)}${text[text.length - 1]}`;
};

const ResultModal = ({ title, data, onClose }) => (
  <div className="mort-receipt-overlay">
    <div className="mort-receipt-search" style={{ maxWidth: 760 }}>
      <div className="mort-popup-title"><strong>{title}</strong><button onClick={onClose}>×</button></div>
      <pre style={{ minHeight: 220, maxHeight: '60vh', overflow: 'auto', padding: 16, whiteSpace: 'pre-wrap' }}>
        {typeof data === 'string' ? data : JSON.stringify(data ?? {}, null, 2)}
      </pre>
      <div className="mort-popup-footer"><button onClick={onClose}>닫기[F9]</button></div>
    </div>
  </div>
);

function CeMortErsList() {
  const navigate = useNavigate();
  const location = useLocation();
  const gridRef = useRef(null);
  const initialSearchRef = useRef(false);
  const toastTimerRef = useRef(null);
  const { user } = useAuth();
  const { activeTabId, removeTab } = useTabs();

  const memberGb = getUserValue(user, 'member_GB', 'MEMBER_GB').toUpperCase();
  const userCompanyId = getUserValue(user, 'company_ID', 'COMPANY_ID');
  const userCompanyKey = userCompanyId.toUpperCase();
  const loginId = getUserValue(user, 'login_ID', 'LOGIN_ID', 'userId').toLowerCase();
  const isStaff = memberGb.startsWith('U');
  const isGovt = memberGb === 'GU';
  const isUu = memberGb === 'UU';
  const showCompany = isStaff || isGovt;
  const showGovt = isStaff;
  const showAuto = !isUu && (isStaff || (isGovt && userCompanyKey === 'HAMYA'));
  const isOperator = OPERATOR_IDS.some(id => loginId.includes(id));

  const [filters, setFilters] = useTabPageState('ceMortErsListSearchFilters', () => initialFilters(user));
  const [rows, setRows] = useState([]);
  const [selectedRow, setSelectedRow] = useState(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');
  const [codeMap, setCodeMap] = useState({});
  const [codeLists, setCodeLists] = useState({});
  const [companies, setCompanies] = useState([]);
  const [resultModal, setResultModal] = useState(null);

  const showToast = useCallback((message) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(message);
    toastTimerRef.current = setTimeout(() => setToast(''), 2800);
  }, []);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }, []);

  const formatCode = useCallback((groupId, value) => codeMap[groupId]?.[value] || value || '', [codeMap]);
  const updateFilter = (name, value) => setFilters(previous => ({ ...previous, [name]: value }));

  const buildRequest = useCallback((condition) => ({
    WORK_CD: '041',
    COMPANY_ID: showCompany ? condition.companyId : userCompanyId,
    CAR_NO: condition.carNo.trim(), PAY_NM: condition.payerName.trim(),
    START_DT: condition.startDate.replace(/-/g, ''), END_DT: condition.endDate.replace(/-/g, ''),
    PROC_ST: isGovt ? '' : condition.processStatus,
    JUDGE_ST: isGovt ? condition.processStatus : '', PAY_ST: condition.payStatus,
    GOVT_ID: isGovt ? userCompanyId : (showGovt ? condition.govtId : ''),
    IMPO_YN: showAuto ? condition.impoYn : '', READ_YN: isGovt ? condition.readYn : '',
    ORDERBY: isGovt ? 'ASC' : 'DESC'
  }), [isGovt, showAuto, showCompany, showGovt, userCompanyId]);

  const search = useCallback(async (condition = filters) => {
    if (isUu && !condition.carNo.trim() && !condition.payerName.trim()) {
      showToast('조회 조건을 입력하셔야 합니다.'); return;
    }
    setLoading(true);
    try {
      const response = await axios.post('/api/constructequip/ers/list', buildRequest(condition));
      const list = response.data?.success && Array.isArray(response.data.list) ? response.data.list : [];
      setRows(list); setSelectedRow(null);
    } catch (error) {
      console.error('건설기계 말소신청현황 조회 실패:', error);
      showToast(error.response?.data?.message || '데이터 조회에 실패했습니다.');
    } finally { setLoading(false); }
  }, [buildRequest, filters, isUu, showToast]);

  useEffect(() => {
    const loadCodes = async () => {
      const groups = ['SGB', 'CEMST', 'PR_ST', 'PAYST', 'JG_ST', 'GOVT', 'IMPO'];
      try {
        const responses = await Promise.all(groups.map(group => axios.get(`/api/codes/${group}`)));
        const maps = {}; const lists = {};
        responses.forEach((response, index) => {
          const list = response.data?.success && Array.isArray(response.data.codes)
            ? response.data.codes.filter(code => code.CODE_ID) : [];
          lists[groups[index]] = list;
          maps[groups[index]] = Object.fromEntries(list.map(code => [code.CODE_ID, code.CODE_NM]));
        });
        setCodeLists(lists); setCodeMap(maps);
      } catch (error) {
        console.error('공통 코드 조회 실패:', error); showToast('공통 코드를 불러오지 못했습니다.');
      }
    };
    loadCodes();
  }, [showToast]);

  useEffect(() => {
    if (!showCompany) return;
    const loadCompanies = async () => {
      try {
        const response = await axios.get('/api/companies', { params: { workCd: '041', ...(isGovt ? { govtId: userCompanyId } : {}) } });
        const list = response.data?.success && Array.isArray(response.data.list) ? response.data.list : [];
        setCompanies(Array.from(new Map(list.map(company => [company.COMPANY_ID, company])).values()));
      } catch (error) {
        console.error('회사 목록 조회 실패:', error); showToast('회사 목록을 불러오지 못했습니다.');
      }
    };
    loadCompanies();
  }, [isGovt, showCompany, showToast, userCompanyId]);

  useEffect(() => {
    if (!user || initialSearchRef.current || isUu) return;
    initialSearchRef.current = true; search();
  }, [isUu, search, user]);

  const rowStatusStyle = useCallback((params) => {
    const status = params.data?.PROC_ST;
    if (status === 'END') return { color: '#0645d8', justifyContent: 'center' };
    if (status === 'RET') return { color: '#d71920', justifyContent: 'center' };
    if (status === 'C_REQ') return { color: '#e66a00', justifyContent: 'center' };
    return { justifyContent: 'center' };
  }, []);

  const columns = useMemo(() => {
    const center = 'ag-center-aligned-cell';
    const statusField = isGovt ? 'JUDGE_ST' : 'PROC_ST';
    const statusCodes = isGovt ? 'JG_ST' : 'PR_ST';
    const result = [
      { headerName: '접수번호', field: 'SERVICE_ID', width: 150, cellClass: center },
      { headerName: '차량번호', field: 'CAR_NO', width: 120, cellClass: center },
      { headerName: '채권가액', field: 'BOND_AMT', width: 105, cellClass: 'ag-right-aligned-cell', valueFormatter: p => Number(p.value || 0).toLocaleString() },
      { headerName: '납부자명', field: 'PAY_NM', width: 105, cellClass: center, valueFormatter: p => isUu ? maskName(p.value) : (p.value || '') },
      { headerName: '처리상태', field: statusField, width: 100, cellStyle: rowStatusStyle, valueFormatter: p => formatCode(statusCodes, p.value) }
    ];
    if (showAuto) result.push({ headerName: '자동부과', field: 'IMPO_YN', width: 85, cellClass: center, valueFormatter: p => formatCode('IMPO', p.value) });
    result.push(
      { headerName: '납부상태', field: 'PAY_ST', width: 90, cellClass: center, valueFormatter: p => formatCode('PAYST', p.value), cellStyle: p => ({ color: p.value === 'N' ? '#d71920' : p.value === 'Y' ? '#0645d8' : undefined, justifyContent: 'center' }) },
      { headerName: '신청일자', field: 'REQUEST_DT', width: 105, cellClass: center, valueFormatter: p => formatDate(p.value) },
      { headerName: '심사일자', field: 'JUDGE_DT', width: 105, cellClass: center, valueFormatter: p => formatDate(p.value) }
    );
    if (showCompany) result.push({ headerName: '회사명', field: 'COMPANY_NM', minWidth: 150, flex: 1 });
    result.push({ headerName: '신청자', field: 'MEMBER_NM', width: 100, cellClass: center });
    if (showCompany) result.push({ headerName: '관청', field: 'GOVT_ID', width: 90, cellClass: center, valueFormatter: p => formatCode('GOVT', p.value) });
    return result;
  }, [formatCode, isGovt, isUu, rowStatusStyle, showAuto, showCompany]);

  const reset = useCallback(() => {
    const next = initialFilters(user); setFilters(next); if (!isUu) search(next);
  }, [isUu, search, setFilters, user]);
  const close = useCallback(() => { if (activeTabId) removeTab(activeTabId); }, [activeTabId, removeTab]);
  const register = useCallback(() => {
    if (!isGovt) navigate(DETAIL_ROUTE, { state: { receiptNo: '', autoLoad: ['UA', 'UU'].includes(memberGb) } });
  }, [isGovt, memberGb, navigate]);

  const exportExcel = useCallback(() => {
    const api = gridRef.current?.api; if (!api) return;
    const date = dateOffset(0).replace(/-/g, '');
    if (userCompanyKey === 'CB008') { api.exportDataAsCsv({ fileName: `${date}_건설기계저당말소현황.csv` }); return; }
    if (!exportAgGridToXlsx(api, `${date}_건설기계저당말소현황.xlsx`, '말소신청현황')) showToast('내보낼 데이터가 없습니다.');
  }, [showToast, userCompanyKey]);

  const operatorAction = useCallback(async (type) => {
    if (type === 'reimpose' && !selectedRow) { showToast('재부과할 신청 건을 선택해 주세요.'); return; }
    if (!selectedRow && filters.carNo.trim().length < 9) { showToast('신청 건을 선택하거나 등록번호를 9자리 이상 입력해 주세요.'); return; }
    if (type === 'reimpose' && !window.confirm('선택한 건을 건기 재부과 요청하시겠습니까?')) return;
    const paths = { ledger: '/api/constructequip/ers/list/ledger', request: '/api/constructequip/ers/list/request', reimpose: '/api/constructequip/ers/list/reimpose' };
    setLoading(true);
    try {
      const response = await axios.post(paths[type], { SERVICE_ID: selectedRow?.SERVICE_ID || '', SEARCH_CAR_NO: filters.carNo.trim() });
      const data = response.data?.data ?? {};
      if (type === 'ledger') setResultModal({ title: '건설기계 원부', data });
      else showToast(data?.message || (type === 'reimpose' ? '재부과 요청이 완료되었습니다.' : '건기 요청이 완료되었습니다.'));
      if (type === 'reimpose') search();
    } catch (error) {
      console.error('건설기계 목록 업무 처리 실패:', error);
      showToast(error.response?.data?.message || '업무 처리에 실패했습니다.');
    } finally { setLoading(false); }
  }, [filters.carNo, search, selectedRow, showToast]);

  const changeProcessStatus = (value) => {
    if (!isGovt) { updateFilter('processStatus', value); return; }
    const next = { ...filters, processStatus: value, impoYn: value === 'J_REQ' ? 'E' : '', readYn: value === 'J_REQ' ? '' : 'Y' };
    setFilters(next); search(next);
  };

  useEffect(() => {
    const keydown = event => {
      if (location.pathname !== ROUTE || resultModal) return;
      if (event.key === 'F2') { event.preventDefault(); search(); }
      else if (event.key === 'F7' && !isUu) { event.preventDefault(); exportExcel(); }
      else if (event.key === 'F8') { event.preventDefault(); reset(); }
      else if (event.key === 'F9') { event.preventDefault(); close(); }
      else if (event.key === 'F10' && !isGovt) { event.preventDefault(); register(); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [close, exportExcel, isGovt, isUu, location.pathname, register, reset, resultModal, search]);

  return (
    <div className="status-container mort-ers-list">
      {toast && <div className="toast-notification">{toast}</div>}
      <div className="status-toolbar">
        <div className="toolbar-left"><span className="toolbar-title">건설기계 말소신청현황</span><span className="title-count">{rows.length}</span> 건</div>
        <div className="toolbar-right">
          {isOperator && <button className="btn-status" onClick={() => operatorAction('ledger')}>원부</button>}
          {isOperator && <button className="btn-status" onClick={() => operatorAction('request')}>건기요청</button>}
          {isOperator && <button className="btn-status" onClick={() => operatorAction('reimpose')}>건기재부과</button>}
          <button className="btn-status" onClick={() => search()} disabled={loading}>조회[F2]</button>
          {!isUu && <button className="btn-status" onClick={exportExcel}>엑셀[F7]</button>}
          <button className="btn-status" onClick={reset}>초기화[F8]</button><button className="btn-status" onClick={close}>닫기[F9]</button>
          <button className="btn-status" onClick={register} disabled={isGovt}>등록[F10]</button>
        </div>
      </div>

      <ErpSection isHeader={true}>
        <div className="erp-row">
          <ErpField label="신청구분" span={5}>
            <select className="erp-input" value="041" disabled><option value="041">건설기계 저당말소</option></select>
            {showCompany && <select className="erp-input" value={filters.companyId} onChange={e => updateFilter('companyId', e.target.value)}>
              <option value="">전체 (회사)</option>{companies.map(company => <option key={company.COMPANY_ID} value={company.COMPANY_ID}>{company.COMPANY_NM}</option>)}
            </select>}
            {showGovt && <select className="erp-input" value={filters.govtId} onChange={e => updateFilter('govtId', e.target.value)}>
              <option value="">전체 (관청)</option>{(codeLists.GOVT || []).map(code => <option key={code.CODE_ID} value={code.CODE_ID}>{code.CODE_NM}</option>)}
            </select>}
          </ErpField>
          <ErpField label="납부자명" span={2}><input className="erp-input" value={filters.payerName} onChange={e => updateFilter('payerName', e.target.value)} /></ErpField>
          <ErpField label="차량번호" span={3}><input className="erp-input" maxLength={16} value={filters.carNo} onChange={e => updateFilter('carNo', e.target.value)} /></ErpField>
        </div>
        <div className="erp-row">
          <ErpField label="신청일자" span={5}>
            <input type="date" className="erp-input" value={filters.startDate} onChange={e => updateFilter('startDate', e.target.value)} /><span>~</span>
            <input type="date" className="erp-input" value={filters.endDate} onChange={e => updateFilter('endDate', e.target.value)} />
          </ErpField>
          <ErpField label="처리상태" span={2}><select className="erp-input" value={filters.processStatus} onChange={e => changeProcessStatus(e.target.value)}>
            <option value="">전체</option>{(codeLists[isGovt ? 'JG_ST' : 'CEMST'] || []).map(code => <option key={code.CODE_ID} value={code.CODE_ID}>{code.CODE_NM}</option>)}
          </select></ErpField>
          <ErpField label="납부상태" span={2}><select className="erp-input" value={filters.payStatus} onChange={e => updateFilter('payStatus', e.target.value)}>
            <option value="">전체</option>{(codeLists.PAYST || []).map(code => <option key={code.CODE_ID} value={code.CODE_ID}>{code.CODE_NM}</option>)}
          </select></ErpField>
          {showAuto && <ErpField label="자동부과" span={2}><select className="erp-input" value={filters.impoYn} onChange={e => updateFilter('impoYn', e.target.value)}>
            <option value="">전체</option>{(codeLists.IMPO || []).map(code => <option key={code.CODE_ID} value={code.CODE_ID}>{code.CODE_NM}</option>)}
          </select></ErpField>}
          {isGovt && <label className="mort-ers-unread"><input type="checkbox" checked={filters.readYn === 'Y'} onChange={e => {
            const next = { ...filters, readYn: e.target.checked ? 'Y' : '' }; setFilters(next); search(next);
          }} />미처리</label>}
        </div>
      </ErpSection>

      <div className="grid-container ag-theme-alpine">
        <AgGridReact ref={gridRef} rowData={rows} columnDefs={columns}
          defaultColDef={{ sortable: true, resizable: true, filter: true }} rowSelection={{ mode: 'singleRow' }} loading={loading}
          getRowId={params => params.data.SERVICE_ID}
          getRowStyle={params => params.data?.EMER_YN === 'Y' ? { backgroundColor: '#fff1ee' } : undefined}
          onSelectionChanged={event => setSelectedRow(event.api.getSelectedRows()[0] || null)}
          onCellClicked={event => {
            if (['SERVICE_ID', 'CAR_NO'].includes(event.colDef.field) && event.value) navigator.clipboard.writeText(String(event.value)).catch(() => {});
          }}
          onRowDoubleClicked={event => navigate(DETAIL_ROUTE, { state: { receiptNo: event.data.SERVICE_ID, autoLoad: true } })} />
      </div>
      {resultModal && <ResultModal title={resultModal.title} data={resultModal.data} onClose={() => setResultModal(null)} />}
    </div>
  );
}

export default CeMortErsList;

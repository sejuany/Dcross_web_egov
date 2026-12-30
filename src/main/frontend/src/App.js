import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import LoginPage from './components/member/LoginPage';
import Layout from './components/layout/Layout';
import { TabProvider } from './context/TabContext';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/common/ProtectedRoute';
import SignupTerm from './components/member/SignupTerm';
import SignForm from './components/member/SignForm';
import WaRoutes from './wa/WaRoutes';
import WaErpRedirect from './wa/auth/WaErpRedirect';
import CustomerRoutes from './customer/CustomerRoutes';
import './App.css';
import CommonPopupProvider from './components/common/CommonPopupProvider';
import Policy from './components/member/Policy';
import NumPlateAppRoutes from './components/numplateapp/NumPlateAppRoutes';
import NumPlateApp from './components/numplateapp/NumPlateApp';
import NumPlateAppLogin from './components/numplateapp/NumPlateAppLogin';
import AttachImageList from './components/numplate/AttachImageList';
import { AttachImageGuard, AttachImageSessionProvider } from './components/numplate/AttachImageSession';
import { ATTACH_IMAGE_LIST, LEGACY_ATTACH_IMAGE_LOGIN, LEGACY_ATTACH_IMAGE_LIST } from './security/attachImageScope';
import WaNewcarGuide from './guide/WaNewcarGuide';
import DacosRoutes from './dacos/DacosRoutes';
import PwaManifest from './components/common/PwaManifest';
import Wb001PaymentReceipt from './components/newcar/Wb001PaymentReceipt';

function App() {
  return (
    <Router>
      <AppRoutes />
    </Router>
  );
}

function AppRoutes() {
  const { search } = useLocation();
  const imageLoginMode = new URLSearchParams(search).get('mode') === 'images';
  return (
    <>
      <PwaManifest />
      <CommonPopupProvider>
          <Routes>
            <Route path={LEGACY_ATTACH_IMAGE_LIST} element={<Navigate replace to={ATTACH_IMAGE_LIST} />} />
            <Route element={<AttachImageSessionProvider />}>
              {imageLoginMode && <Route path="/numplateapp/login" element={<NumPlateAppLogin imageManagement />} />}
              <Route path={LEGACY_ATTACH_IMAGE_LOGIN} element={<NumPlateAppLogin imageManagement />} />
              <Route element={<AttachImageGuard><NumPlateApp /></AttachImageGuard>}>
                <Route path={ATTACH_IMAGE_LIST} element={<AttachImageList />} />
              </Route>
            </Route>
            <Route element={<AuthProvider><Outlet /></AuthProvider>}>
            <Route path="/" element={<Navigate replace to="/login" />} />
            <Route path="/login" element={<LoginPage />} />
			{/* 개인정보 처리방침 */}
			<Route path="/policy" element={<Policy />} />
			<Route path="/guide/wa-newcar" element={<WaNewcarGuide />} />
            <Route path="/wa/*" element={<WaRoutes />} />
            <Route path="/dealer/*" element={<DacosRoutes />} />
            <Route path="/newcar/wb001-receipt/:serviceId" element={<ProtectedRoute><Wb001PaymentReceipt /></ProtectedRoute>} />
            <Route path="/signup" element={<SignupTerm />} />
            <Route path="/signup-form" element={<SignForm />} />
			{/* 고객용 업로드 페이지 */}
			<Route path="/customer/*" element={<CustomerRoutes />} />
			{/* 일반 ERP 로그인과 분리된 모바일 번호판 앱 라우트 */}
			<Route path="/numplateapp/*" element={<NumPlateAppRoutes />} />

            <Route
              path="/*"
              element={(
                <WaErpRedirect>
                  <TabProvider>
                    <ProtectedRoute>
                      <Layout />
                    </ProtectedRoute>
                  </TabProvider>
                </WaErpRedirect>
              )}
            />
            </Route>
          </Routes>
      </CommonPopupProvider>
    </>
  );
}

export default App;

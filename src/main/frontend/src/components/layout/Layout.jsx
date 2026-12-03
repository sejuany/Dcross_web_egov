import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import { LogOut, Settings, Bell, ChevronRight, X, ClipboardList } from 'lucide-react';

import { useTabs } from '../../context/TabContext';
import { useAuth } from '../../context/AuthContext';
import { protectedRouteComponents } from '../../routes/AppRouteRegistry';
import { ATTACH_IMAGE_LIST, LEGACY_ATTACH_IMAGE_LIST } from '../../security/attachImageScope';
import AppSwitcher from '../common/AppSwitcher';
import './Layout.css';
const getValue = (row, key) => {
    if (!row) return '';

    return (
        row[key] ??
        row[key.toLowerCase()] ??
        row[key.toUpperCase()] ??
        ''
    );
};

/**
 * TM_MAINMENU 한 row를 React에서 쓰기 쉬운 형태로 정규화.
 *
 * 중요:
 * - id      : 기존 TM_MAINMENU.ID, 권한/계층 판단용
 * - title   : TM_MAINMENU.NAME, 화면 표시명
 * - webId   : React 탭 ID
 * - webPath : React Router path
 */
const normalizeMenuRow = (row) => {
    const id = String(getValue(row, 'ID')).trim();
    const name = String(getValue(row, 'NAME')).trim();
    const fileName = String(getValue(row, 'FILENAME')).trim();
    const imageId = String(getValue(row, 'IMAGEID')).trim();
    const viewAuth = String(getValue(row, 'VIEWAUTH')).trim();
    const writeAuth = String(getValue(row, 'WRITEAUTH')).trim();
    const message = String(getValue(row, 'MESSAGE')).trim();
    const filterUse = String(getValue(row, 'FILTERUSE')).trim();
    const etcData = String(getValue(row, 'ETCDATA')).trim();
    const webId = String(getValue(row, 'WEBID')).trim();
    const webPath = String(getValue(row, 'WEBPATH')).trim();

    return {
        id,
        title: name,
        fileName,
        imageId,
        viewAuth,
        writeAuth,
        message,
        filterUse,
        etcData,
        webId,
        webPath,
    };
};

/**
 * 서버에서 권한 필터링된 TM_MAINMENU 목록을
 * React Layout에서 사용할 menuConfig 구조로 변환한다.
 *
 * 결과 예:
 * {
 *   '저당설정': [
 *      {
 *          id: 'mort-reg-request',
 *          menuId: '1010',
 *          title: '설정등록',
 *          path: '/mortgage/mort-reg-request'
 *      }
 *   ]
 * }
 */
export const buildAuthorizedMenuConfig = (rawMenuList, companyId) => {
    const rows = Array.isArray(rawMenuList)
        ? rawMenuList
            .map(normalizeMenuRow)
            .filter(menu => menu.id && menu.title)
        : [];

    const topMenus = rows.filter(menu => menu.id.length === 2);
    if (companyId === 'WB002') {
        topMenus.sort((a, b) => Number(b.title === '신규등록') - Number(a.title === '신규등록'));
    }
    const childMenus = rows.filter(menu => menu.id.length > 2);

    const result = {};

    topMenus.forEach((topMenu) => {
		const children = childMenus
		    .filter(child => child.id.startsWith(topMenu.id))

		    // 기존 disabled 메뉴는 웹 메뉴에서 제외
		    .filter(child => child.fileName !== 'disabled')

		    // 웹으로 연결할 수 있는 메뉴만 표시
		    .filter(child => child.webPath)

		    // 신규등록 메뉴 안에서는 신규신청현황을 맨 위로 올림
		    .sort((a, b) => {
		        if (topMenu.title === '신규등록') {
		            if (a.title === '신규신청현황') return -1;
		            if (b.title === '신규신청현황') return 1;
		        }

		        return Number(a.id) - Number(b.id);
		    })

		    .map((child) => {
		        const isManualMortgageRequest = child.title === '말소수동신청'
		            || child.fileName.toLowerCase().includes('mortersrequestv22');
		        return {
		            id: child.webId || child.id,
		            menuId: child.id,
		            title: child.title,
		            path: isManualMortgageRequest
		                ? '/mortgageerase/mort-ers-m-request'
		                : child.webPath,
		            raw: child,
		        };
		    });

        // 하위 메뉴가 하나라도 있는 상위 메뉴만 노출
        if (children.length > 0) {
            result[topMenu.title] = children;
        }
    });

    return result;
};

const pendingSummaryRows = [
    { name: '저당설정', done: 0, processing: 1259, pending: 26 },
    { name: '저당말소', done: 0, processing: 876, pending: 8 },
    { name: '저당권변경', done: 0, processing: 2, pending: 0 },
    { name: '신규등록', done: 0, processing: 558, pending: 27 },
    { name: '이전등록', done: 17, processing: 197, pending: 9 },
    { name: '보험가입확인', done: 213, processing: 182, pending: 34 },
    { name: '변경등록', done: 0, processing: 19, pending: 0 },
    { name: '등록증재발급', done: 3, processing: 0, pending: 0 },
    { name: '번호판재발급', done: 0, processing: 0, pending: 0 },
    { name: '건기설정', done: 0, processing: 28, pending: 3 },
    { name: '건기말소', done: 0, processing: 37, pending: 2 },
    { name: '경정관리', done: 2, processing: 0, pending: 1 },
];

const Header = ({ activeCategory, setActiveCategory, menuConfig }) => {
    const { user, logout } = useAuth();
    const { addTab } = useTabs();

    const categories = Object.keys(menuConfig || {});

    const memberName =
        user?.member_NM ||
        user?.MEMBER_NM ||
        user?.memberNm ||
        '사용자';

    return (
        <header className="main-header">
            <div className="header-left">
                <nav className="top-nav">
                    {categories.map(cat => (
                        <button
                            key={cat}
                            className={`nav-item ${activeCategory === cat ? 'active' : ''}`}
                            onClick={() => setActiveCategory(cat)}
                        >
                            {cat}
                        </button>
                    ))}
                </nav>
            </div>

            <div className="header-right">
                <div className="user-info">
                    <Bell size={18} className="icon" />

                    <span className="user-name">
                        {memberName}님 환영합니다.
                    </span>

                    <button
                        className="header-btn"
                        onClick={() =>
                            addTab(
                                'member-password-check',
                                '회원정보수정',
                                '/mypage/member-password-check'
                            )
                        }
                    >
                        <Settings size={18} /> 회원정보수정
                    </button>

                    <button className="header-btn logout" onClick={logout}>
                        <LogOut size={18} /> Logout
                    </button>
                </div>
            </div>
        </header>
    );
};

const Sidebar = ({ activeCategory, menuConfig }) => {
    const { addTab } = useTabs();
    const { user } = useAuth();

    const menuItems = menuConfig?.[activeCategory] || [];
    const companyId = String(
        user?.COMPANY_ID ??
        user?.company_ID ??
        user?.companyId ??
        user?.company_id ??
        ''
    ).toLowerCase();
    const showPendingSummary = companyId === 'dacos';

    return (
        <aside className="main-sidebar">
            <div className="sidebar-logo-area">
                <AppSwitcher
                    currentApp="web"
                    logoSrc="/logo_navy_horizontal.png"
                    logoClassName="sidebar-logo"
                    onWebDacosClick={() => addTab('home', '홈', '/home')}
                />
            </div>

            <div className="sidebar-group" style={{ flex: 1, overflowY: 'auto' }}>
                <h3 className="group-title">{activeCategory || '메뉴'}</h3>

                <ul className="sidebar-menu">
                    {menuItems.length === 0 && (
                        <li
                            className="menu-item"
                            style={{ cursor: 'default', opacity: 0.7 }}
                        >
                            표시할 메뉴가 없습니다.
                        </li>
                    )}

                    {menuItems.map(item => (
                        <li
                            key={item.id}
                            className="menu-item"
                            onClick={() => {
                                if ([ATTACH_IMAGE_LIST, LEGACY_ATTACH_IMAGE_LIST].includes(item.path)) {
                                    window.open(ATTACH_IMAGE_LIST, '_blank', 'noopener');
                                } else {
                                    addTab(item.id, item.title, item.path);
                                }
                            }}
                        >
                            <ChevronRight size={14} /> {item.title}
                        </li>
                    ))}
                </ul>
            </div>

            {showPendingSummary && (
                <div className="sidebar-pending-panel" aria-label="미처리내역">
                    <div className="sidebar-pending-title">
                        <ClipboardList size={13} />
                        <span>미처리내역</span>
                    </div>

                    <table className="sidebar-pending-table">
                        <thead>
                            <tr>
                                <th>구분</th>
                                <th>완료</th>
                                <th>중</th>
                                <th>미</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pendingSummaryRows.map(row => (
                                <tr key={row.name}>
                                    <th title={row.name}>{row.name}</th>
                                    <td>{row.done.toLocaleString()}</td>
                                    <td>{row.processing.toLocaleString()}</td>
                                    <td className={row.pending > 0 ? 'pending-emphasis' : ''}>
                                        {row.pending.toLocaleString()}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </aside>
    );
};

const TabBar = () => {
    const { tabs, activeTabId, switchTab, removeTab } = useTabs();

    const activeTab = tabs.find(tab => tab.id === activeTabId);

    useEffect(() => {
        if (activeTab) {
            document.title = `주식회사 다코스 - ${activeTab.title}`;
        } else {
            document.title = '주식회사 다코스';
        }
    }, [activeTabId, activeTab]);

    return (
        <div className="tab-wrapper">
            <div className="tab-bar">
                {tabs.map((tab) => (
                    <div
                        key={tab.id}
                        className={`tab-item ${activeTabId === tab.id ? 'active' : ''}`}
                        onClick={() => switchTab(tab.id)}
                    >
                        <span className="tab-title">{tab.title}</span>

                        {tab.closable && (
                            <X
                                size={14}
                                className="tab-close"
                                onClick={(e) => removeTab(tab.id, e)}
                            />
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};

const Layout = ({ children }) => {
    const location = useLocation();
    const { user } = useAuth();
    const companyId = user?.company_ID ?? user?.COMPANY_ID;
    const { activeTabId, tabs, addTab, recentlyClosedPath } = useTabs();

    const [layoutWidth] = useState('100%');
    const [menuConfig, setMenuConfig] = useState({});
    const [activeCategory, setActiveCategory] = useState('');
    const [menuLoading, setMenuLoading] = useState(true);
    const [cachedPanes, setCachedPanes] = useState([]);

    const currentTab = tabs.find(t => t.id === activeTabId);
    const activePath = currentTab?.path || location.pathname;
    const currentRouteComponent = protectedRouteComponents[location.pathname];
    const currentRouteTab = tabs.find(tab => tab.path === location.pathname);

    const categories = useMemo(() => Object.keys(menuConfig || {}), [menuConfig]);

    const getTitleByPath = useCallback((path) => {
        if (path === '/home') return '홈';

        const menuItems = Object.values(menuConfig || {}).flat();
        const menu = menuItems.find(item => item.path === path);

        if (menu?.title) {
            return menu.title;
        }

        return path.split('/').filter(Boolean).pop() || '홈';
    }, [menuConfig]);

    const getMenuEntryByPath = useCallback((path) => {
        const entries = Object.entries(menuConfig || {});

        for (const [category, items] of entries) {
            const menu = items.find(item => item.path === path);

            if (menu) {
                return { category, menu };
            }
        }

        return null;
    }, [menuConfig]);

    useEffect(() => {
        let mounted = true;

        const loadMyMenus = async () => {
            try {
                setMenuLoading(true);

                const res = await axios.post('/api/menu/my-menus', {});
                const list = res.data?.list || [];

                console.log('[내 권한 메뉴 원본]', list);

                const authorizedMenuConfig = buildAuthorizedMenuConfig(list, companyId);

                console.log('[내 권한 메뉴 변환 결과]', authorizedMenuConfig);

                if (!mounted) return;

                const authorizedCategories = Object.keys(authorizedMenuConfig);

                if (authorizedCategories.length > 0) {
                    setMenuConfig(authorizedMenuConfig);

                    setActiveCategory(prev =>
                        prev && authorizedMenuConfig[prev]
                            ? prev
                            : authorizedCategories[0]
                    );
                } else {
                    console.warn('[내 권한 메뉴 없음]');
                    setMenuConfig({});
                    setActiveCategory('');
                }
            } catch (err) {
                console.error('[내 권한 메뉴 조회 실패]', err);

                if (!mounted) return;

                setMenuConfig({});
                setActiveCategory('');
            } finally {
                if (mounted) {
                    setMenuLoading(false);
                }
            }
        };

        loadMyMenus();

        return () => {
            mounted = false;
        };
    }, [companyId]);

    useEffect(() => {
        if (!activeCategory && categories.length > 0) {
            setActiveCategory(categories[0]);
        }
    }, [activeCategory, categories]);

    useEffect(() => {
        if (menuLoading || !currentRouteComponent) {
            return;
        }

        const currentMenuEntry = getMenuEntryByPath(location.pathname);

        if (!currentMenuEntry) {
            return;
        }

        const { category, menu } = currentMenuEntry;

        setActiveCategory(prev =>
            prev === category
                ? prev
                : category
        );

        const tabForPath = tabs.find(tab => tab.path === location.pathname);

        if (
            tabForPath &&
            (tabForPath.id !== menu.id || tabForPath.title !== menu.title)
        ) {
            addTab(menu.id, menu.title, menu.path, {
                state: location.state
            });
        }
    }, [
        addTab,
        currentRouteComponent,
        getMenuEntryByPath,
        location.pathname,
        location.state,
        menuLoading,
        tabs
    ]);

    useEffect(() => {
        if (!currentRouteComponent) {
            return;
        }

        if (!currentRouteTab) {
            if (recentlyClosedPath === location.pathname) {
                return;
            }

            addTab(location.pathname, getTitleByPath(location.pathname), location.pathname, {
                state: location.state
            });

            return;
        }

        setCachedPanes(prevPanes => {
            const paneId = currentRouteTab?.id || location.pathname;
            const existingPane = prevPanes.find(pane => pane.path === location.pathname);

            if (existingPane) {
                if (existingPane.id === paneId) {
                    return prevPanes;
                }

                return prevPanes.map(pane =>
                    pane.path === location.pathname
                        ? { ...pane, id: paneId }
                        : pane
                );
            }

            return [
                ...prevPanes,
                {
                    id: paneId,
                    path: location.pathname,
                    Component: currentRouteComponent,
                },
            ];
        });
    }, [
        addTab,
        currentRouteComponent,
        currentRouteTab,
        getTitleByPath,
        location.pathname,
        location.state,
        recentlyClosedPath
    ]);

    useEffect(() => {
        const openTabPaths = new Set(tabs.map(tab => tab.path));

        setCachedPanes(prevPanes =>
            prevPanes.filter(pane =>
                openTabPaths.has(pane.path) ||
                (pane.path === location.pathname && recentlyClosedPath !== pane.path)
            )
        );
    }, [location.pathname, recentlyClosedPath, tabs]);

    return (
        <div className="app-container">
            <div className="app-layout" style={{ maxWidth: layoutWidth }}>
                <div className="layout-body">
                    <Sidebar
                        activeCategory={activeCategory}
                        menuConfig={menuConfig}
                    />

                    <div className="main-wrapper">
                        <Header
                            activeCategory={activeCategory}
                            setActiveCategory={setActiveCategory}
                            menuConfig={menuConfig}
                        />

                        <TabBar />

                        <div className="navigation-path">
                            <span className="path-icon">»</span>
                            <span className="path-text">
                                {menuLoading
                                    ? '메뉴 불러오는 중...'
                                    : `${activeCategory || '메뉴'} ${
                                        currentTab?.title ? `> ${currentTab.title}` : ''
                                    }`}
                            </span>
                        </div>

                        <main className="main-content">
                            <div className="content-inner">
                                {children || (
                                    <>
                                        {cachedPanes.map(({ id, path, Component }) => (
                                            <div
                                                key={id}
                                                className="keep-alive-pane"
                                                style={{
                                                    display: path === activePath ? 'block' : 'none',
                                                    height: '100%',
                                                }}
                                            >
                                                <Component />
                                            </div>
                                        ))}

                                        {!currentRouteComponent && (
                                            <div className="keep-alive-pane">
                                                요청한 화면을 찾을 수 없습니다.
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        </main>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Layout;

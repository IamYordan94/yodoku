import { Outlet, useLocation } from 'react-router-dom';
import AppTabBar from '../components/app/AppTabBar';
import { TAB_PATHS } from '../components/app/tabPaths';
import { isNativeApp } from '../utils/platform';

export default function HomeLayout() {
  const { pathname } = useLocation();
  // The bottom tabs belong to the app only, and only on its four main pages.
  const tabs = isNativeApp() && TAB_PATHS.includes(pathname);
  return (
    <div className={tabs ? 'yodoku-plate yk-has-tabs' : 'yodoku-plate'}>
      <Outlet />
      {tabs && <AppTabBar />}
    </div>
  );
}

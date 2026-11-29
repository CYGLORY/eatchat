import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Spin } from 'antd';
import { hasValidSession } from '../services/cloudbase';

/**
 * 路由守卫：未登录访问受保护路由 → 重定向 /login（SPEC AC-03）
 */
export default function ProtectedRoute() {
  const location = useLocation();
  const [state, setState] = useState<'checking' | 'authed' | 'guest'>('checking');

  useEffect(() => {
    let alive = true;
    hasValidSession().then((ok) => {
      if (alive) setState(ok ? 'authed' : 'guest');
    });
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  if (state === 'checking') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
        <Spin size="large" />
      </div>
    );
  }
  if (state === 'guest') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}

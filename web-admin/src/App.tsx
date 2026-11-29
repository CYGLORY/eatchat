import { Component, lazy, Suspense } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Button, Result, Spin } from 'antd';
import ProtectedRoute from './components/ProtectedRoute';
import AppLayout from './components/AppLayout';

const Login = lazy(() => import('./pages/Login'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const BloggerList = lazy(() => import('./pages/BloggerList'));
const BloggerEdit = lazy(() => import('./pages/BloggerEdit'));
const StoreList = lazy(() => import('./pages/StoreList'));
const StoreEdit = lazy(() => import('./pages/StoreEdit'));
const VideoList = lazy(() => import('./pages/VideoList'));
const VideoEdit = lazy(() => import('./pages/VideoEdit'));
const ImageManage = lazy(() => import('./pages/ImageManage'));
const ImportPage = lazy(() => import('./pages/ImportPage'));
const CaptureCreate = lazy(() => import('./pages/CaptureCreate'));
const AuditLogs = lazy(() => import('./pages/AuditLogs'));
const FeedbackList = lazy(() => import('./pages/FeedbackList'));
const ChangePassword = lazy(() => import('./pages/ChangePassword'));
const AdminList = lazy(() => import('./pages/AdminList'));

function PageFallback() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
      <Spin size="large" />
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // 路由级错误边界：阻止整页白屏
    void _error;
    void _info;
  }

  render() {
    if (this.state.hasError) {
      return (
        <Result
          status="error"
          title="页面加载失败"
          subTitle="出现异常，请重试或返回首页"
          extra={
            <Button type="primary" onClick={() => window.location.reload()}>
              重试
            </Button>
          }
        />
      );
    }
    return this.props.children;
  }
}

/** 路由配置：React.lazy 路由级分包（SPEC §10 性能目标） */
export default function App() {
  return (
    <HashRouter>
      <ErrorBoundary>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/bloggers" element={<BloggerList />} />
                <Route path="/bloggers/new" element={<BloggerEdit />} />
                <Route path="/bloggers/:id" element={<BloggerEdit />} />
                <Route path="/stores" element={<StoreList />} />
                <Route path="/stores/new" element={<StoreEdit />} />
                <Route path="/stores/:id" element={<StoreEdit />} />
                <Route path="/videos" element={<VideoList />} />
                <Route path="/videos/new" element={<VideoEdit />} />
                <Route path="/videos/:id" element={<VideoEdit />} />
                <Route path="/images" element={<ImageManage />} />
                <Route path="/import" element={<ImportPage />} />
                <Route path="/capture" element={<CaptureCreate />} />
                <Route path="/audit-logs" element={<AuditLogs />} />
                <Route path="/feedback" element={<FeedbackList />} />
                <Route path="/admins" element={<AdminList />} />
                <Route path="/change-password" element={<ChangePassword />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </HashRouter>
  );
}

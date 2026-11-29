import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Form, Input } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { signInWithPassword } from '../services/cloudbase';

interface LoginForm {
  username: string;
  password: string;
}

/** 登录页：左品牌区 + 右表单卡（page-prompts §1） */
export default function Login() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed] = useState(() => searchParams.get('changed') === '1');

  const onFinish = async (values: LoginForm) => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPassword(values.username.trim(), values.password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      // 失败仅提示，不清空已输入内容（SPEC AC-02）
      setError(err instanceof Error ? err.message : '登录失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      {/* 左品牌区：Teal 纯色底 */}
      <div
        className="login-brand"
        style={{
          flex: '0 0 52%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '48px 56px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: 'rgba(255,255,255,0.18)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 600,
              fontSize: 16
            }}
          >
            吃
          </span>
          <span style={{ fontSize: 24, fontWeight: 600, color: '#fff', letterSpacing: '-0.02em' }}>
            吃点啥
          </span>
        </div>
        <div>
          <div style={{ fontSize: 18, color: 'rgba(255,255,255,0.7)', marginBottom: 12 }}>
            吃点啥管理平台
          </div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', letterSpacing: '0.06em' }}>
            仅限平台运营人员使用
          </div>
        </div>
      </div>

      {/* 右表单卡 */}
      <div
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--color-bg)',
          padding: 24
        }}
      >
        <div
          style={{
            width: 400,
            background: 'var(--color-surface)',
            borderRadius: 'var(--radius-lg)',
            padding: '40px 36px',
            boxShadow: 'var(--shadow-sm)',
            border: '1px solid var(--color-border-soft)'
          }}
        >
          <h1 style={{ fontSize: 20, fontWeight: 600, color: 'var(--color-fg)', marginBottom: 4 }}>
            登录管理后台
          </h1>
          <p style={{ fontSize: 13, color: 'var(--color-muted)', marginBottom: 24 }}>
            使用平台运营账号登录
          </p>
          {changed ? (
            <Alert
              type="success"
              showIcon
              message="密码修改成功，请使用新密码登录"
              style={{ marginBottom: 16 }}
            />
          ) : null}
          {error ? (
            <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
          ) : null}
          <Form<LoginForm> layout="vertical" onFinish={onFinish} requiredMark={false}>
            <Form.Item
              label="用户名"
              name="username"
              rules={[{ required: true, message: '请输入用户名' }]}
            >
              <Input
                size="large"
                prefix={<UserOutlined style={{ color: 'var(--color-meta)' }} />}
                placeholder="请输入用户名"
                autoComplete="username"
              />
            </Form.Item>
            <Form.Item
              label="密码"
              name="password"
              rules={[{ required: true, message: '请输入密码' }]}
            >
              <Input.Password
                size="large"
                prefix={<LockOutlined style={{ color: 'var(--color-meta)' }} />}
                placeholder="请输入密码"
                autoComplete="current-password"
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={loading}>
              登录
            </Button>
          </Form>
        </div>
      </div>
    </div>
  );
}

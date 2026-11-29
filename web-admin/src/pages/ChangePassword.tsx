import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Form, Input } from 'antd';
import { KeyOutlined, LockOutlined } from '@ant-design/icons';
import { changePassword, signOut } from '../services/cloudbase';

interface ChangePasswordForm {
  oldPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/** 修改密码：旧密码校验后设置新密码，成功后强制重新登录 */
export default function ChangePassword() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFinish = async (values: ChangePasswordForm) => {
    setLoading(true);
    setError(null);
    try {
      await changePassword(values.oldPassword, values.newPassword);
      await signOut();
      navigate('/login?changed=1', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '密码修改失败，请稍后重试');
      setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: 480, margin: '48px auto', padding: '0 24px' }}>
      <Card>
        <h2 style={{ fontSize: 18, fontWeight: 600, color: 'var(--color-fg)', marginBottom: 4 }}>
          修改密码
        </h2>
        <p style={{ fontSize: 13, color: 'var(--color-muted)', marginBottom: 24 }}>
          修改成功后需使用新密码重新登录
        </p>
        {error ? (
          <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
        ) : null}
        <Form<ChangePasswordForm> layout="vertical" onFinish={onFinish} requiredMark={false}>
          <Form.Item
            label="当前密码"
            name="oldPassword"
            rules={[{ required: true, message: '请输入当前密码' }]}
          >
            <Input.Password
              size="large"
              prefix={<KeyOutlined style={{ color: 'var(--color-meta)' }} />}
              placeholder="请输入当前密码"
              autoComplete="current-password"
            />
          </Form.Item>
          <Form.Item
            label="新密码"
            name="newPassword"
            rules={[
              { required: true, message: '请输入新密码' },
              { min: 8, message: '新密码至少 8 位' },
              {
                validator: (_, value: string) => {
                  if (!value || /[a-zA-Z]/.test(value) === false || /\d/.test(value) === false) {
                    return Promise.reject(new Error('新密码需同时包含字母和数字'));
                  }
                  return Promise.resolve();
                }
              }
            ]}
          >
            <Input.Password
              size="large"
              prefix={<LockOutlined style={{ color: 'var(--color-meta)' }} />}
              placeholder="至少 8 位，包含字母和数字"
              autoComplete="new-password"
            />
          </Form.Item>
          <Form.Item
            label="确认新密码"
            name="confirmPassword"
            dependencies={['newPassword']}
            rules={[
              { required: true, message: '请再次输入新密码' },
              ({ getFieldValue }) => ({
                validator: (_, value: string) => {
                  if (!value || getFieldValue('newPassword') === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(new Error('两次输入的新密码不一致'));
                }
              })
            ]}
          >
            <Input.Password
              size="large"
              prefix={<LockOutlined style={{ color: 'var(--color-meta)' }} />}
              placeholder="请再次输入新密码"
              autoComplete="new-password"
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" size="large" block loading={loading}>
            确认修改
          </Button>
        </Form>
      </Card>
    </div>
  );
}
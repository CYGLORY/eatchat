import type { ThemeConfig } from 'antd';

/**
 * Ant Design 5 ConfigProvider 主题映射
 * 来源：docs/web-admin/design-tokens.json（已锁定）—— 唯一 Token 出处，禁止在组件内散落颜色值
 */
export const antdTheme: ThemeConfig = {
  token: {
    colorPrimary: '#0F766E',
    colorPrimaryHover: '#115E59',
    colorPrimaryActive: '#134E4A',
    colorPrimaryBg: '#F0FDFA',
    colorSuccess: '#16A34A',
    colorWarning: '#D97706',
    colorError: '#DC2626',
    colorInfo: '#2563EB',
    colorBgLayout: '#F8FAFC',
    colorBgContainer: '#FFFFFF',
    colorBgElevated: '#FFFFFF',
    colorText: '#0F172A',
    colorTextSecondary: '#475569',
    colorTextTertiary: '#64748B',
    colorTextQuaternary: '#94A3B8',
    colorBorder: '#E2E8F0',
    colorBorderSecondary: '#F1F5F9',
    borderRadius: 6,
    borderRadiusLG: 8,
    controlHeight: 32,
    fontFamily:
      "'Inter', 'Noto Sans SC', -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif",
    fontSize: 14,
    fontSizeSM: 13
  },
  components: {
    Layout: {
      headerBg: '#FFFFFF',
      siderBg: '#FFFFFF',
      bodyBg: '#F8FAFC'
    },
    Menu: {
      itemSelectedBg: '#F0FDFA',
      itemSelectedColor: '#0F766E',
      itemColor: '#475569',
      itemHoverBg: '#F1F5F9',
      itemHeight: 40,
      groupTitleColor: '#94A3B8'
    },
    Table: {
      headerBg: '#F1F5F9',
      headerColor: '#475569',
      rowHoverBg: '#F8FAFC',
      cellPaddingBlock: 12
    },
    Card: {
      paddingLG: 20
    }
  }
};

import { useEffect, useState } from 'react';
import { Button, Cascader, Form, Input, InputNumber, Select, Space, message } from 'antd';
import type { FormInstance } from 'antd';
import { AimOutlined, CloudUploadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { REGION_TREE } from '../data/regions';
import { isCascadeComplete, joinRegionPath, parseRegionPath } from '../services/region-path';
import { enrichStoreInfo } from '../services/baidu-maps';

const CATEGORIES = ['美食', '小吃', '饮品', '正餐', '甜品', '其他'];

/** 人均消费输入：表单存分（averagePriceCents），界面按元输入/显示 */
export function PriceYuanInput({
  value,
  onChange
}: {
  value?: number | null;
  onChange?: (v: number | null) => void;
}) {
  const yuan = value == null ? null : Math.round(value) / 100;
  return (
    <InputNumber
      min={0}
      precision={2}
      style={{ width: 240 }}
      placeholder="人均消费（元）"
      addonAfter="元"
      value={yuan}
      onChange={(v) => onChange?.(v == null ? null : Math.round((v as number) * 100))}
    />
  );
}

export interface StoreFormValues {
  name: string;
  category: string;
  cityName: string;
  address?: string;
  imagePath?: string;
  latitude?: number | null;
  longitude?: number | null;
  averagePriceCents?: number | null;
  tags?: string[];
  /** POI 分类标签：一般由自动补全带入，也可手工增删 */
  poiTags?: string[];
  businessHours?: string;
  isLocalSpecialty?: boolean;
}

interface StoreFormFieldsProps {
  form: FormInstance<StoreFormValues>;
  disabled: boolean;
  geocoding: boolean;
  onGeocode: () => void;
  onOpenPicker: () => void;
}

/** 门店编辑主表单字段（抽出以控制 StoreEdit 页面文件体积） */
export default function StoreFormFields({ form, disabled, geocoding, onGeocode, onOpenPicker }: StoreFormFieldsProps) {
  const [cascade, setCascade] = useState<string[]>([]);
  const [street, setStreet] = useState('');
  const [enriching, setEnriching] = useState(false);
  const cityNameValue = Form.useWatch('cityName', form);

  const enrichStore = async () => {
    const name = form.getFieldValue('name');
    const address = form.getFieldValue('address');
    const city = form.getFieldValue('cityName');

    if (!name?.trim() || !address?.trim() || !city?.trim()) {
      message.warning('请先填写门店名称、城市和地址');
      return;
    }

    setEnriching(true);
    try {
      // 地址是必传的：百度同名门店很多（连锁店尤其），靠地址才能挑对分店
      const enriched = await enrichStoreInfo(name, address, city);

      // 完全没命中：给出可执行指引，而不是一句模糊的“已补全”
      if (enriched.matchedName === null) {
        message.warning('百度未检索到这家门店，请检查店名与城市，或手动填写', 6);
        return;
      }

      // 回填表单字段。注意：只动 poiTags，绝不覆盖平台编辑的 tags
      const filled: string[] = [];
      if (enriched.businessHours) {
        form.setFieldsValue({ businessHours: enriched.businessHours });
        filled.push('营业时间');
      }
      if (enriched.averagePriceCents !== null) {
        form.setFieldsValue({ averagePriceCents: enriched.averagePriceCents });
        filled.push('人均消费');
      }
      // POI 分类可手工编辑，所以只在为空时带入，避免抹掉人工改过的值
      const currentPoiTags = form.getFieldValue('poiTags');
      if (enriched.poiTags.length > 0 && (currentPoiTags ?? []).length === 0) {
        form.setFieldsValue({ poiTags: enriched.poiTags });
        filled.push('POI 分类');
      }
      // 坐标只作兜底：坐标的权威来源是「地址转坐标」（腾讯位置服务，返回 gcj02）。
      // 已有坐标说明人工/腾讯那条线已经填过，绝不覆盖。
      const hasCoordinate = form.getFieldValue('latitude') != null && form.getFieldValue('longitude') != null;
      if (enriched.latitude !== null && enriched.longitude !== null && !hasCoordinate) {
        form.setFieldsValue({
          latitude: enriched.latitude,
          longitude: enriched.longitude
        });
        filled.push('坐标');
      }
      // 分类为空时用 POI 一级分类兜底，仅在未选过的情况下填，不覆盖人工选择
      const currentCategory = form.getFieldValue('category');
      if (!currentCategory && enriched.poiTags.length > 0) {
        form.setFieldsValue({ category: enriched.poiTags[0] });
        filled.push('分类');
      }

      // 门店名可能同名多家，必须让操作者看到命中的是哪一家、地址对不对
      const matched = `命中：${enriched.matchedName}${
        enriched.matchedAddress ? `（${enriched.matchedAddress}）` : ''
      }`;

      if (!enriched.matchConfident) {
        message.warning(
          `已补全${filled.length ? `：${filled.join('、')}` : ''}。${matched}，但有多家同名门店难分主次，请核对是否补到了正确的分店`,
          8
        );
        return;
      }

      if (filled.length === 0) {
        message.warning(`${matched}，但该门店没有可补全的营业时间/人均/分类信息，请手动填写`, 6);
        return;
      }

      message.success(`已补全：${filled.join('、')}。${matched}`, 5);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '自动补全失败');
    } finally {
      setEnriching(false);
    }
  };

  useEffect(() => {
    const { cascade: c, street: s } = parseRegionPath(cityNameValue ?? '');
    setCascade(c);
    setStreet(s);
  }, [cityNameValue]);

  return (
    <Form form={form} layout="vertical" requiredMark={false} disabled={disabled}>
      <Form.Item label="门店名称" name="name" rules={[{ required: true, message: '请输入门店名称' }]}>
        <Input placeholder="门店名称" maxLength={120} />
      </Form.Item>
      <Form.Item label="分类" name="category">
        <Select
          allowClear
          placeholder="选择分类"
          options={CATEGORIES.map((c) => ({ value: c, label: c }))}
        />
      </Form.Item>
      <Form.Item
        label="城市"
        name="cityName"
        rules={[
          { required: true, message: '请选择城市' },
          {
            validator: (_, value: string) =>
              isCascadeComplete(parseRegionPath(value ?? '').cascade)
                ? Promise.resolve()
                : Promise.reject(new Error('请选择到市一级'))
          }
        ]}
      >
        <Cascader
          options={REGION_TREE}
          value={cascade}
          onChange={(v) => {
            const next = (v ?? []) as string[];
            setCascade(next);
            form.setFieldsValue({ cityName: joinRegionPath(next, street) });
          }}
          changeOnSelect
          showSearch
          placeholder="省 / 市 / 区县"
          style={{ width: '100%' }}
        />
      </Form.Item>
      <Form.Item label="街道 / 村镇（选填）">
        <Input
          value={street}
          onChange={(e) => {
            const next = e.target.value;
            setStreet(next);
            form.setFieldsValue({ cityName: joinRegionPath(cascade, next) });
          }}
          placeholder="街道、村镇（选填）"
          maxLength={100}
        />
      </Form.Item>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <Form.Item label="地址" name="address" style={{ flex: 1 }}>
          <Input placeholder="门店地址" maxLength={240} />
        </Form.Item>
        <Button
          icon={<AimOutlined />}
          loading={geocoding}
          onClick={onGeocode}
          style={{ marginTop: 30 }}
          title="用腾讯位置服务按地址解析坐标（返回 gcj02，权威来源）"
        >
          地址转坐标
        </Button>
        <Button
          icon={<ThunderboltOutlined />}
          loading={enriching}
          onClick={enrichStore}
          style={{ marginTop: 30 }}
          type="primary"
          title="用百度地图补全营业时间、人均消费、POI 分类；坐标仅在为空时兜底"
        >
          自动补全门店信息
        </Button>
      </div>
      <Form.Item
        label="经纬度"
        required={false}
        extra="权威来源是「地址转坐标」（腾讯，gcj02）；「自动补全」仅在经纬度为空时用百度坐标换算兜底，不会覆盖已填值"
      >
        <Space>
          <Form.Item name="latitude" noStyle rules={[{ type: 'number', min: -90, max: 90, message: '纬度范围 -90~90' }]}>
            <InputNumber placeholder="纬度" style={{ width: 150 }} precision={6} />
          </Form.Item>
          <Form.Item name="longitude" noStyle rules={[{ type: 'number', min: -180, max: 180, message: '经度范围 -180~180' }]}>
            <InputNumber placeholder="经度" style={{ width: 150 }} precision={6} />
          </Form.Item>
        </Space>
      </Form.Item>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <Form.Item
          label="门店图片路径"
          name="imagePath"
          rules={[{ required: true, message: '请选择或填写门店图片路径' }]}
          style={{ flex: 1 }}
        >
          <Input placeholder="云存储路径或 cloud:// 文件ID" maxLength={500} />
        </Form.Item>
        <Button icon={<CloudUploadOutlined />} onClick={onOpenPicker} style={{ marginTop: 30 }}>
          从云存储选择
        </Button>
      </div>
      <Form.Item label="人均消费（元）" name="averagePriceCents">
        <PriceYuanInput />
      </Form.Item>
      <Form.Item
        label="POI 分类"
        name="poiTags"
        tooltip="一般由「自动补全门店信息」从百度地图带入，也可手动增删修改；公开页显示在平台标签之前"
      >
        <Select mode="tags" placeholder="点上方「自动补全」获取，或输入后回车自行添加" maxCount={20} />
      </Form.Item>
      <Form.Item
        label="平台标签"
        name="tags"
        tooltip="平台编辑标签，默认为空不显示；公开页显示在 POI 分类之后"
      >
        <Select mode="tags" placeholder="输入后回车添加标签（如 地道风味、人气老店）" maxCount={20} />
      </Form.Item>
      <Form.Item label="营业时间" name="businessHours">
        <Input placeholder="如 10:00-22:00" maxLength={120} />
      </Form.Item>
      <Form.Item label="本地特色" name="isLocalSpecialty">
        <Select
          options={[
            { value: true, label: '是' },
            { value: false, label: '否' }
          ]}
        />
      </Form.Item>
    </Form>
  );
}

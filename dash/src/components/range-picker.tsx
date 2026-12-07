import { Radio } from '@arco-design/web-react';
import type { RangeDays } from '@/types/admin';

export function RangePicker({ value, onChange }: { value: RangeDays; onChange: (days: RangeDays) => void }) {
  return (
    <Radio.Group type="button" size="small" value={value} onChange={(next) => onChange(next as RangeDays)}>
      <Radio value={7}>近 7 天</Radio>
      <Radio value={30}>近 30 天</Radio>
      <Radio value={90}>近 90 天</Radio>
    </Radio.Group>
  );
}

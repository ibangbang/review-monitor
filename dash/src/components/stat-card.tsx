import { Card, Typography } from '@arco-design/web-react';

export function StatCard({
  title,
  value,
  suffix,
  accent,
}: {
  title: string;
  value: number | string;
  suffix?: string;
  accent?: 'red' | 'orange';
}) {
  const color = accent === 'red' ? 'var(--color-danger-6)' : accent === 'orange' ? 'rgb(var(--orange-6))' : undefined;
  return (
    <Card size="small" style={{ height: '100%' }}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {title}
      </Typography.Text>
      <div style={{ fontSize: 26, fontWeight: 600, lineHeight: 1.4, color }}>{value}</div>
      {suffix ? <div className="muted">{suffix}</div> : null}
    </Card>
  );
}

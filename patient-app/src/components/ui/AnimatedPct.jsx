// ─────────────────────────────────────────────
//  components/ui/AnimatedPct.jsx
//  ตัวเลขเปอร์เซ็นต์แบบ count-up animation
// ─────────────────────────────────────────────
import { useCountUp } from './AnimatedStatCard';

export function AnimatedPct({ pct }) {
  const value = useCountUp(pct, 1000, true);

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, lineHeight: 1, justifyContent: 'center' }}>
      <span style={{ fontSize: 45, fontWeight: 900, color: '#111111', lineHeight: 1 }}>{value}</span>
      <span style={{ fontSize: 45, fontWeight: 900, color: '#111111', lineHeight: 1 }}>%</span>
    </div>
  );
}
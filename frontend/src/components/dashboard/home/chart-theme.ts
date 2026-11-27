import { computed } from 'vue';
import { useTheme } from 'vuetify';

/** Màu biểu đồ đi theo theme sáng/tối của app. */
export function useChartTheme() {
  const theme = useTheme();
  return computed(() => {
    const dark = theme.current.value.dark;
    const c = theme.current.value.colors;
    return {
      dark,
      primary: c.primary,
      received: dark ? '#00F2FF' : '#2962ff',
      sent: dark ? '#7C8CFF' : '#00b8a9',
      ai: dark ? '#FFB74D' : '#ff9100',
      muted: dark ? 'rgba(230,241,255,0.35)' : 'rgba(31,35,48,0.25)',
      grid: dark ? 'rgba(230,241,255,0.08)' : 'rgba(31,35,48,0.06)',
      text: dark ? 'rgba(230,241,255,0.7)' : 'rgba(31,35,48,0.6)',
      tooltipBg: dark ? '#1D2D50' : '#1f2330',
    };
  });
}

export function withAlpha(hex: string, alpha: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

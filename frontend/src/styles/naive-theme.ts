import type { GlobalThemeOverrides } from 'naive-ui'

function readCssVariable(name: string, fallback: string): string {
  if (typeof document === 'undefined') {
    return fallback
  }

  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

export function createNaiveThemeOverrides(): GlobalThemeOverrides {
  return {
    common: {
      primaryColor: readCssVariable('--color-brand-primary', '#2f7d5b'),
      primaryColorHover: readCssVariable('--color-brand-primary-hover', '#25634a'),
      primaryColorPressed: readCssVariable('--color-brand-primary-pressed', '#1f523d'),
      primaryColorSuppl: readCssVariable('--color-brand-primary-hover', '#25634a'),
      successColor: readCssVariable('--color-success', '#2f7d5b'),
      warningColor: readCssVariable('--color-warning', '#b87721'),
      errorColor: readCssVariable('--color-error', '#c44b4b'),
      borderRadius: readCssVariable('--radius-md', '12px'),
      fontFamily: readCssVariable(
        '--font-sans',
        "'Inter', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      ),
    },
  }
}

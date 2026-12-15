const primary = '#00C7FF';
const primaryDark = '#009ECB';
const primaryLight = '#E6F9FF';
const primarySoft = '#F2FBFE';

export const tabHeaderLayout = { minHeight: 64, paddingHorizontal: 16, titleSize: 24, actionSize: 44, radius: 12 };

export default {
  primary,
  primaryDark,
  primaryLight,
  primarySoft,
  light: {
    text: '#0F172A',
    textMuted: '#64748B',
    background: '#F8FAFC',
    cardBackground: '#FFFFFF',
    tabBarBackground: '#F2FAFD',
    tabHeaderBorder: '#DCE8EE',
    tabHeaderControl: '#F1F6F9',
    tabHeaderAction: '#DEF4FC',
    tabHeaderActionInk: '#07516A',
    tabActiveBackground: '#BAEDFD',
    border: '#BAEDFD',
    tint: primaryDark,
    tabIconDefault: '#4C7383',
    tabIconSelected: '#0E3542',
  },
  dark: {
    text: '#FFFFFF',
    textMuted: '#A1AAB5',
    background: '#0D1117',
    cardBackground: '#161B22',
    tabBarBackground: '#0E1720',
    tabHeaderBorder: '#2B3945',
    tabHeaderControl: '#202B35',
    tabHeaderAction: '#153845',
    tabHeaderActionInk: '#C0EFFF',
    tabActiveBackground: '#21434F',
    border: '#30363D',
    tint: primary,
    tabIconDefault: '#A9C7D4',
    tabIconSelected: '#F2FAFD',
  },
};

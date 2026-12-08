/** Native navigator colors mirror the semantic tokens in global.css. */
export const residentPalette = {
  light: {
    canvas: "#F5F5F7",
    surface: "#FFFFFF",
    surfaceSecondary: "#EFEFF2",
    border: "#E5E5EA",
    text: "#1D1D1F",
    muted: "#6E6E73",
    accent: "#D9480F",
    accentText: "#C2410C",
    accentForeground: "#FFFFFF",
    soft: "#FFF2EB",
  },
  dark: {
    canvas: "#0F1012",
    surface: "#1A1B1E",
    surfaceSecondary: "#24262B",
    border: "#2E3138",
    text: "#F5F5F7",
    muted: "#A1A1A6",
    accent: "#FB923C",
    accentText: "#FB923C",
    accentForeground: "#141416",
    soft: "#332016",
  },
} as const;

export const residentLayout = {
  horizontal: 20,
  rowGap: 12,
  sectionGap: 24,
  radius: 12,
  cardRadius: 20,
  sheetRadius: 26,
} as const;

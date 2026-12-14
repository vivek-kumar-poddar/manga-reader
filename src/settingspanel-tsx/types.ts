export const tabs = ['Reading', 'Appearance', 'Storage', 'Server', 'About'] as const;
export type TabName = (typeof tabs)[number];

export const formatBytes = (n: number) =>
  n < 1048576
    ? (n / 1024).toFixed(0) + ' KB'
    : n < 1073741824
      ? (n / 1048576).toFixed(1) + ' MB'
      : (n / 1073741824).toFixed(1) + ' GB';

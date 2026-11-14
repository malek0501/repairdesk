/**
 * Common models per brand, offered as suggestions while typing (free text is always accepted).
 * Kept short on purpose: the phones most often seen in North African repair shops. Edit freely.
 */
export const MODELS: Record<string, string[]> = {
  Apple: [
    'iPhone 16 Pro Max', 'iPhone 16 Pro', 'iPhone 16', 'iPhone 15 Pro Max', 'iPhone 15 Pro', 'iPhone 15',
    'iPhone 14 Pro Max', 'iPhone 14 Pro', 'iPhone 14', 'iPhone 13 Pro Max', 'iPhone 13 Pro', 'iPhone 13', 'iPhone 13 mini',
    'iPhone 12 Pro Max', 'iPhone 12 Pro', 'iPhone 12', 'iPhone 11 Pro Max', 'iPhone 11 Pro', 'iPhone 11',
    'iPhone XS Max', 'iPhone XS', 'iPhone XR', 'iPhone X', 'iPhone SE (2022)', 'iPhone SE (2020)', 'iPhone 8 Plus', 'iPhone 8', 'iPhone 7',
  ],
  Samsung: [
    'Galaxy S24 Ultra', 'Galaxy S24', 'Galaxy S23 Ultra', 'Galaxy S23', 'Galaxy S22 Ultra', 'Galaxy S22', 'Galaxy S21', 'Galaxy S20',
    'Galaxy A55', 'Galaxy A54', 'Galaxy A35', 'Galaxy A34', 'Galaxy A25', 'Galaxy A24', 'Galaxy A15', 'Galaxy A14', 'Galaxy A05s',
    'Galaxy A53', 'Galaxy A52', 'Galaxy A51', 'Galaxy A33', 'Galaxy A32', 'Galaxy A23', 'Galaxy A13', 'Galaxy A12', 'Galaxy A04s',
    'Galaxy Note 20 Ultra', 'Galaxy Z Flip 5', 'Galaxy Z Fold 5',
  ],
  Xiaomi: [
    'Redmi Note 13 Pro', 'Redmi Note 13', 'Redmi Note 12 Pro', 'Redmi Note 12', 'Redmi Note 11', 'Redmi Note 10', 'Redmi Note 9',
    'Redmi 13C', 'Redmi 12C', 'Redmi 12', 'Redmi 10', 'Redmi 9A', 'Redmi A3', 'Poco X6 Pro', 'Poco X5', 'Poco F5', 'Poco M5',
    'Xiaomi 14', 'Xiaomi 13T', 'Xiaomi 12',
  ],
  Huawei: ['Nova 12', 'Nova 11', 'Nova 10', 'Nova 9', 'Y9 Prime', 'Y7', 'Y6', 'P40 Lite', 'P30 Lite', 'P30', 'Mate 20 Lite'],
  Oppo: ['Reno 11', 'Reno 10', 'Reno 8', 'A98', 'A78', 'A58', 'A38', 'A18', 'A17', 'A57', 'A16', 'A15'],
  Realme: ['Realme 12 Pro', 'Realme 11', 'Realme C67', 'Realme C55', 'Realme C53', 'Realme C35', 'Realme C33', 'Realme C21'],
  Infinix: ['Hot 40 Pro', 'Hot 40i', 'Hot 30', 'Hot 30i', 'Note 40', 'Note 30', 'Smart 8', 'Smart 7'],
  Tecno: ['Spark 20 Pro', 'Spark 20', 'Spark 10 Pro', 'Spark 10', 'Camon 20', 'Pova 5', 'Pop 7'],
};

export const BRANDS = Object.keys(MODELS);

/** Models for whatever is typed in the brand box ("samsung" works too). */
export function modelsFor(brand: string): string[] {
  const key = BRANDS.find((b) => b.toLowerCase() === brand.trim().toLowerCase());
  return key ? MODELS[key] : [];
}

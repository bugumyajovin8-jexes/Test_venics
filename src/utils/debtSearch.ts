/**
 * Finding a debt on Madeni (2026-12-02): by the customer's name, their phone
 * number, or anything they took on credit.
 *
 * Every word typed must be found somewhere, in any order: "mama asha" finds
 * "Mama Asha Juma", and "asha panadol" finds her Panadol debt.
 *
 * A phone number matches however either side wrote it: 0712 345 678,
 * +255712345678 and 255712345678 are the same number, and part of one is
 * enough ("345678").
 */

/** The number as a Tanzanian would dial it locally: digits only, 255 → 0. */
const localPhone = (s: string) => {
  const digits = s.replace(/\D/g, '');
  return digits.startsWith('255') ? '0' + digits.slice(3) : digits;
};

export interface SearchableDebt {
  customer_name?: string | null;
  customer_phone?: string | null;
}

/** null when nothing is typed: show every debt. */
export function debtMatcher(query: string): ((debt: SearchableDebt, products: string[]) => boolean) | null {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  return (debt, products) => {
    const text = [debt.customer_name ?? '', ...products].join(' ').toLowerCase();
    const phone = localPhone(debt.customer_phone ?? '');
    return words.every(word => {
      if (text.includes(word)) return true;
      // A number: compared with the phone, in its local form on both sides.
      if (!/^[+\d()-]+$/.test(word)) return false;
      const digits = localPhone(word);
      return digits.length >= 3 && phone.includes(digits);
    });
  };
}

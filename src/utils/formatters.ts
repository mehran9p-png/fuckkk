import type { Locale } from '@/types/schemas';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function formatNum(
  value: number | null | undefined,
  locale: Locale,
  persianDigits: boolean,
  maxFractionDigits = 2
): string {
  if (value == null || Number.isNaN(value)) return '—';
  const formatted = new Intl.NumberFormat(locale === 'fa-IR' && persianDigits ? 'fa-IR' : 'en-US', {
    maximumFractionDigits: maxFractionDigits,
  }).format(value);
  return locale === 'fa-IR' && persianDigits ? toPersianDigits(formatted) : formatted;
}

/** Formats ISO date strings using Jalali (Shamsi) calendar in Persian mode via Intl fa-IR-u-ca-persian. */
export function formatDateTime(
  iso: string | null | undefined,
  locale: Locale,
  persianDigits: boolean,
  withTime = true
): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const tag = locale === 'fa-IR' ? 'fa-IR-u-ca-persian' : 'en-US';
  const opts: Intl.DateTimeFormatOptions = withTime
    ? { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { year: 'numeric', month: '2-digit', day: '2-digit' };
  const raw = new Intl.DateTimeFormat(tag, opts).format(d);
  if (locale === 'fa-IR' && !persianDigits) {
    return raw.replace(/[۰-۹]/g, (c) => String(PERSIAN_DIGITS.indexOf(c)));
  }
  return raw;
}
